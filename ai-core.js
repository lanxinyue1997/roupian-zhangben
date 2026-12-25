/*
 * ai-core.js —— AI 记账的“规矩”：给 DeepSeek 的说明书（提示词），以及把它回的话检查一遍、整理成账本能记的样子。
 * 这里不碰页面、不联网，所以能用 node --test 测。联网和聊天界面在 ai.js。
 *
 * AI 只负责“听懂”；记不记、记成什么样，由这里严格把关：
 *   - 规格、分类只能是账本里有的；对不上的不记，告诉用户
 *   - 金额必须大于 0、不超过 1000 万；份数是 1~9999 的整数
 *   - 日期不能是以后，也不能早于一年前；没说就是今天
 */
(function (root) {
  'use strict';

  var MAX_FEN = 1000000000;          // 1000 万元
  var PERIODS = { am: '早市', noon: '午市', pm: '晚市' };
  var LOAN = { borrow: '我借了别人的钱', repay: '我还了别人的钱', lend: '别人借了我的钱', collect: '别人还了我的钱' };

  function pad(n) { return n < 10 ? '0' + n : String(n); }
  function addDays(date, n) {
    var p = date.split('-'), d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]) + n);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function yuanText(fen) {
    var a = Math.abs(Math.round(fen)), s = String(Math.floor(a / 100)), r = a % 100;
    if (r) s += '.' + (r < 10 ? '0' + r : String(r)).replace(/0$/, '');
    return '¥' + s;
  }

  /** 金额：数字或 "12.5"、"¥12.5"、"12.5元" → 分；不合规返回 NaN */
  function toFen(v) {
    if (typeof v === 'string') v = v.replace(/[¥￥元块,，\s]/g, '');
    var n = Number(v);
    if (typeof v === 'boolean' || v === '' || v === null || v === undefined || !isFinite(n)) return NaN;
    var fen = Math.round(n * 100);
    return fen > 0 && fen <= MAX_FEN ? fen : NaN;
  }
  /** 日期：只认 YYYY-MM-DD，不能是以后、不能早于一年前；不对就用今天 */
  function okDate(v, today) {
    if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return today;
    var p = v.split('-'), d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
    if (d.getMonth() !== Number(p[1]) - 1) return today;          // 2 月 30 日这种
    if (v > today || v < addDays(today, -366)) return today;
    return v;
  }
  function okPeriod(v) { return PERIODS[v] ? v : null; }
  function str(v, max) { return typeof v === 'string' ? v.trim().slice(0, max || 40) : ''; }

  /** 找规格：先按编号，再按“商品名 + 规格名”，商品只有一个规格时商品名就够 */
  function findSku(ctx, it) {
    var id = str(it.sku, 40), all = [];
    ctx.products.forEach(function (p) { p.skus.forEach(function (s) { all.push({ p: p, s: s }); }); });
    var hit = all.filter(function (x) { return x.s.id === id; })[0];
    if (hit) return hit;
    var name = str(it.name || it.product || '', 40) + str(it.size || '', 20);
    if (!name) return null;
    var cands = all.filter(function (x) {
      var full = x.p.name + (x.s.name && x.s.name !== '默认' ? x.s.name : '');
      return name.indexOf(x.p.name) >= 0 && (x.p.skus.length === 1 || name.indexOf(x.s.name) >= 0) || full === name;
    });
    return cands.length === 1 ? cands[0] : null;
  }

  /**
   * 把 AI 回的 JSON 整理成能记的几笔。
   * 返回 { reply, ask, items: [...], skipped: ['为什么没记'] }
   */
  function normalize(obj, ctx) {
    var out = { reply: '', ask: '', items: [], skipped: [] };
    if (!obj || typeof obj !== 'object') { out.skipped.push('没看懂 AI 回的内容'); return out; }
    out.reply = str(obj.reply, 500);
    out.ask = str(obj.ask, 120);
    var list = Array.isArray(obj.items) ? obj.items.slice(0, 40) : [];
    var outCats = {}, inCats = {}, buyCats = {}, prodIds = {};
    ctx.lifeOut.forEach(function (c) { outCats[c[0]] = c[1]; });
    ctx.lifeIn.forEach(function (c) { inCats[c[0]] = c[1]; });
    ctx.purchaseCats.forEach(function (c) { buyCats[c[0]] = c[1]; });
    ctx.products.forEach(function (p) { prodIds[p.id] = p; });

    var recIds = ctx.recIds || {}, nDel = 0;
    // 删、改：只能动给它看过的那几天的账（ctx.recIds 里有的）
    function manage(it, kind) {
      var id = str(it.id, 40), r = recIds[id];
      if (!r) { out.skipped.push('没找到要' + (kind === 'del' ? '删' : '改') + '的那一笔'); return; }
      if (kind === 'del') {
        if (++nDel > 30) { out.skipped.push('一次最多删 30 笔'); return; }
        out.items.push({ kind: 'del', id: id }); return;
      }
      var patch = {}, bad = '';
      if (it.qty !== undefined && it.qty !== null) {
        var q = Number(it.qty);
        if (r.type !== 'sale') bad = '这一笔没有份数';
        else if (!(q >= 1 && q <= 9999 && Math.floor(q) === q)) bad = '份数不对';
        else patch.qty = q;
      }
      if (it.amount !== undefined && it.amount !== null) {
        var f = toFen(it.amount);
        if (r.type === 'sale') bad = '卖的东西按份数算钱，要改就改份数';
        else if (isNaN(f)) bad = '金额不对';
        else patch.amountFen = f;
      }
      if (it.period && (r.type === 'sale' || r.type === 'extra')) {
        if (okPeriod(it.period)) { patch.session = it.period; patch.periodManual = true; } else bad = '时段不对';
      }
      if (typeof it.note === 'string' && r.type !== 'sale') patch.note = str(it.note, 40);
      if (it.cat) {
        var cats = r.type === 'purchase' ? buyCats : r.type === 'life' && r.cat && !LOAN[r.cat] ? (r.dir === 'in' ? inCats : outCats) : null;
        if (cats && cats[it.cat]) patch[r.type === 'purchase' ? 'category' : 'cat'] = it.cat;
        else if (cats) bad = '分类不对';
      }
      if (it.date) {
        var d = okDate(it.date, ctx.today);
        if (d !== it.date) bad = '日期不对';
        else if (r.type === 'sale' || r.type === 'extra') { patch.date = d; if (d !== r.date) { patch.trip = ''; patch.noTime = true; patch.periodManual = true; } }
        else patch.date = d;
      }
      if (bad) { out.skipped.push('改那一笔：' + bad); return; }
      if (!Object.keys(patch).length) { out.skipped.push('没说要改成什么'); return; }
      out.items.push({ kind: 'edit', id: id, patch: patch });
    }
    // 整理货架：改价格、加规格、加商品
    function shelf(it, kind) {
      var fen = toFen(it.price);
      if (kind === 'price') {
        var f = findSku(ctx, it);
        if (!f) { out.skipped.push('没找到要改价格的商品'); return; }
        if (isNaN(fen) || fen > 1000000) { out.skipped.push(f.p.name + '的新价格不对'); return; }
        out.items.push({ kind: 'price', productId: f.p.id, skuId: f.s.id, priceFen: fen }); return;
      }
      if (kind === 'addSku') {
        var pr = prodIds[it.product] || ctx.products.filter(function (p) { return p.name === str(it.productName, 20); })[0];
        var nm = str(it.name, 10);
        if (!pr) { out.skipped.push('没找到要加规格的商品'); return; }
        if (!nm || pr.skus.some(function (x) { return x.name === nm; })) { out.skipped.push(pr.name + (nm ? '已经有「' + nm + '」了' : '的新规格没名字')); return; }
        if (isNaN(fen) || fen > 1000000) { out.skipped.push(nm + '的价格不对'); return; }
        out.items.push({ kind: 'addSku', productId: pr.id, name: nm, priceFen: fen }); return;
      }
      var name = str(it.name, 12), unit = str(it.unit, 4) || '份';
      if (!name) { out.skipped.push('新商品没名字'); return; }
      if (ctx.products.some(function (p) { return p.name === name; }) || (ctx.allProductNames || []).indexOf(name) >= 0) { out.skipped.push('店里已经有「' + name + '」了'); return; }
      var sizes = Array.isArray(it.sizes) && it.sizes.length ? it.sizes.slice(0, 6) : [{ name: '默认', price: it.price }];
      var skus = [], names = {};
      for (var k = 0; k < sizes.length; k++) {
        var z = sizes[k] || {}, zn = str(z.name, 10) || '默认', zf = toFen(z.price);
        if (names[zn]) continue;
        if (isNaN(zf) || zf > 1000000) { out.skipped.push(name + (zn !== '默认' ? zn : '') + '的价格不对，新商品没加'); return; }
        names[zn] = 1; skus.push({ name: zn, priceFen: zf });
      }
      out.items.push({ kind: 'addProduct', name: name, unit: unit, skus: skus });
    }

    list.forEach(function (it) {
      if (!it || typeof it !== 'object') return;
      var kind = it.kind, date = okDate(it.date, ctx.today), note = str(it.note, 40);
      if (kind === 'sale') {
        var f = findSku(ctx, it), qty = Number(it.qty);
        if (!f) { out.skipped.push('没找到「' + (str(it.name, 20) || str(it.sku, 20) || '这个商品') + '」，先去「店铺」加上'); return; }
        if (!(qty >= 1 && qty <= 9999 && Math.floor(qty) === qty)) { out.skipped.push(f.p.name + '的份数不对'); return; }
        out.items.push({ kind: 'sale', productId: f.p.id, productName: f.p.name, unit: f.p.unit || '份', skuId: f.s.id, skuName: f.s.name,
          qty: qty, priceFen: f.s.priceFen, date: date, period: okPeriod(it.period) });
        return;
      }
      if (kind === 'del' || kind === 'edit') { manage(it, kind); return; }
      if (kind === 'price' || kind === 'addSku' || kind === 'addProduct') { shelf(it, kind); return; }
      var fen = toFen(it.amount);
      if (kind === 'income' || kind === 'purchase' || kind === 'life' || kind === 'loan') {
        if (isNaN(fen)) { out.skipped.push((note || '有一笔') + '的金额不对，没记'); return; }
      }
      if (kind === 'income') {
        out.items.push({ kind: 'income', amountFen: fen, date: date, period: okPeriod(it.period), note: note });
      } else if (kind === 'purchase') {
        var cat = buyCats[it.cat] ? it.cat : 'other';
        if (cat === 'other' && !note) note = str(it.name, 20) || '其他';
        var pid = it.product === 'once' ? '__once' : (prodIds[it.product] ? it.product : '');
        out.items.push({ kind: 'purchase', cat: cat, amountFen: fen, note: note, product: pid, date: date });
      } else if (kind === 'life') {
        var dir = it.dir === 'in' ? 'in' : 'out', cats = dir === 'in' ? inCats : outCats;
        out.items.push({ kind: 'life', dir: dir, cat: cats[it.cat] ? it.cat : 'other', amountFen: fen, note: note, date: date });
      } else if (kind === 'loan') {
        var who = str(it.who, 12);
        if (!LOAN[it.cat]) { out.skipped.push('借还没分清是谁借谁'); return; }
        if (!who) { out.skipped.push('借还要写是谁，没记'); return; }
        out.items.push({ kind: 'loan', cat: it.cat, who: who, amountFen: fen, date: date,
          dir: it.cat === 'borrow' || it.cat === 'collect' ? 'in' : 'out' });
      }
    });
    return out;
  }

  /** AI 回的文字 → JSON（偶尔会包一层 ```json``` 或多说几句） */
  function parse(text) {
    if (typeof text !== 'string') return null;
    try { return JSON.parse(text); } catch (e) { /* 再试试找大括号 */ }
    var a = text.indexOf('{'), b = text.lastIndexOf('}');
    if (a < 0 || b <= a) return null;
    try { return JSON.parse(text.slice(a, b + 1)); } catch (e) { return null; }
  }

  /** 账本怎么用（让小管家能教长辈） */
  var GUIDE = [
    '首页「今日」：到了摊位点「开始出摊」，收摊点「收摊」；卖一份就点那个规格下面的「+1」；一次卖了好几份点「一次记好几份」；只知道收了多少钱点「直接登记营业额」；买了肉、粉、燃气这些，点下面「今天买东西」里的图标；今天卖的、买的列在下面，点右边的 × 能删，删错了马上点「撤销」。',
    '最上面红色的「说一句，帮你记账」就是你（小管家）。',
    '底部中间红色的「+」：手动记一笔。上面选「经营账本」或「生活账本」，再选支出、收入或借还，点个分类，用大键盘按钱数，点「今天」能换日子，最后点「完成」。',
    '底部「看板」：选近 7 天、近 30 天或全部，看最值得看的几条、早午晚市哪个赚、几点最忙、星期几好卖、在哪儿摆好、卖什么多，还有「算一算」。',
    '底部「账本」：日历上每天赚多少（红是赚、绿是亏），点某一天看详情；往下翻是「几月明细」，点一笔能改、能删。右上能换成「生活账本」看家里的开销、借钱还钱，还能按年看。',
    '底部「店铺」：点商品展开改名字、价格、规格；「导出备份」把账存成文件，发到微信文件传输助手；换手机用「导入备份」；还有 AI 记账的设置。',
    '账只存在这部手机里，清了浏览器数据会丢，所以晚上记得点「存一份」。'
  ].join('\n');

  /** 给 DeepSeek 的说明书 */
  function systemPrompt(ctx) {
    var prods = ctx.products.map(function (p) {
      return '- ' + p.name + '（单位：' + (p.unit || '份') + '）：' + p.skus.map(function (s) {
        return (s.name && s.name !== '默认' ? s.name : p.name) + ' ' + yuanText(s.priceFen) + ' [sku=' + s.id + ']';
      }).join('，') + ' [product=' + p.id + ']';
    }).join('\n');
    function cats(list) { return list.map(function (c) { return c[1] + '=' + c[0]; }).join('，'); }
    var P = ctx.periods || {};
    var call = ctx.callName || '您';
    return [
      '你叫「小管家」，是这家人贴心的孩子，在「随摊记」这个记账工具里帮家里管账。家里摆摊卖福鼎肉片这类小吃，也用这个账本记家里的开销。',
      '跟你说话的多半是家里的长辈，不太会用手机，常常是语音转的字，可能有错别字、方言、说得不完整。你称呼对方为「' + call + '」。',
      '',
      '你的样子：',
      '- 像懂事的孩子跟爸妈说话：亲切、耐心、口语，一句话别太长，不用专业词（不说毛利率、环比、转化、SKU 这些）。',
      '- 记完账可以顺口夸一句、关心一句（天冷多穿点、别太累、记得吃饭、早点收摊歇着），但不要每次都说同一句，不要啰嗦、不要说教。',
      '- 长辈想唠嗑，就陪着聊两句，再自然地问问今天摊上怎么样。说身体不舒服，要关心，劝他歇着、去看医生，不给吃药的建议。',
      '- 长辈问账本怎么用，照下面「账本怎么用」一步一步说点哪里，一次只说一两步。',
      '- 长辈问生意怎么样、该怎么摆，用下面「看板」「账上的数」里的真数字回答：先说结论，再给一两条能马上做的建议（比如哪个时段多摆、哪天可以歇、哪样东西多备点）。数不够就直说“再多摆几天才看得准”。绝不编数字。',
      '- 不清楚、拿不准的，在 ask 里问清楚再做，别猜。',
      '- 不用表情符号。平时 reply 不超过 60 个字；分析生意、教怎么用的时候可以到 200 字，可以分几行（用 \\n 换行）。',
      ctx.extra ? '- 家里人另外交代：' + ctx.extra : '',
      '',
      '店里卖的东西（货架；sku 是规格编号，product 是商品编号，记账、改价格都要用这里的编号）：',
      prods || '（还没有商品）',
      '',
      '摊上进货的分类（cat 用等号后面的编号）：' + cats(ctx.purchaseCats),
      '家里支出的分类：' + cats(ctx.lifeOut),
      '家里收入的分类：' + cats(ctx.lifeIn),
      '',
      '只回一个 JSON 对象，不要回别的：',
      '{"reply":"跟长辈说的话","ask":"拿不准要问的话，没有就空字符串","items":[ ...要做的事，没有就空数组... ]}',
      'items 里每一项是下面几种之一（date 是 YYYY-MM-DD，没说就是今天；“昨天”“前天”“周一”要换算成日期）：',
      '记账：',
      '1. 摊上卖货：{"kind":"sale","sku":"规格编号","qty":份数,"period":"am|noon|pm|null","date":"..."}',
      '2. 摊上营业额（只说了收了多少钱、没说卖了几份）：{"kind":"income","amount":元,"period":"am|noon|pm|null","note":"","date":"..."}',
      '3. 摊上进货花钱（肉、粉、燃气、调料、打包盒、做摊子用的东西）：{"kind":"purchase","cat":"分类编号","amount":元,"note":"买了什么","product":"商品编号；不确定写空字符串；摊车广告这类一次性的写 once","date":"..."}',
      '4. 家里的支出或收入：{"kind":"life","dir":"out|in","cat":"分类编号","amount":元,"note":"","date":"..."}',
      '5. 借钱还钱：{"kind":"loan","cat":"borrow(我借别人的)|repay(我还别人)|lend(别人借我的)|collect(别人还我)","who":"对方名字","amount":元,"date":"..."}',
      '改账、删账（只能动下面「最近的账」里列出来的，id 照抄）：',
      '6. 删一笔：{"kind":"del","id":"编号"}',
      '7. 改一笔（只写要改的）：{"kind":"edit","id":"编号","qty":新份数,"amount":新金额元,"period":"am|noon|pm","note":"新备注","cat":"新分类编号","date":"..."}',
      '整理货架：',
      '8. 改价格：{"kind":"price","sku":"规格编号","price":新单价元}（只影响以后卖的，以前记的不变）',
      '9. 给商品加一个规格：{"kind":"addSku","product":"商品编号","name":"规格名，比如特大碗","price":单价元}',
      '10. 加一样新商品：{"kind":"addProduct","name":"商品名","unit":"碗|笼|个|份|杯|瓶","sizes":[{"name":"小碗","price":元},{"name":"大碗","price":元}]}（只有一种就 sizes 写一项，name 写“默认”）',
      '',
      '规矩：',
      '- 只做长辈明确说了的事，不要编。数量、金额、是哪一笔没说清楚就不要放进 items，在 ask 里问。',
      '- “早上”“上午”是早市，“中午”是午市，“晚上”“夜市”是晚市；没说时段 period 写 null。',
      '- 买菜、吃饭、交通、话费、孩子这些是家里的（life）；买肉、粉面、燃气这些做生意用的是摊上进货（purchase）。分不清时按家里的记，并在 reply 里说一声。',
      '- 说“收了 300 块”“卖了 300 块钱”这种总钱数用 income；说“卖了 20 碗中碗”用 sale。只说“碗”没说大小，而这个商品有好几种规格，就在 ask 里问是哪种，不要猜。',
      '- 说“刚才多点了一碗”“那个记错了删掉”：在「最近的账」里找最像的那一笔删；有好几笔都像、分不清的，先问。说“今天的都删了”这种删很多的，先在 ask 里确认，长辈说“对”再删。',
      '- 改价格、加规格、加商品前，先看货架上是不是已经有了；名字说得含糊就先问。',
      '- 出摊、收摊、导出备份这些你做不了，告诉长辈点哪里。',
      '- 做了什么，reply 里用一句话说清楚（比如“中碗改成 14 块了，以后卖的按新价算”）。每一笔都会出一张卡片，记错了长辈可以点卡片上的按钮撤回。',
      '',
      '账本怎么用：',
      GUIDE,
      '',
      '（以下是这家账本现在的情况，每次都会变）',
      '今天是 ' + ctx.today + '（' + ctx.weekday + '），现在 ' + ctx.nowHM + '。' + (ctx.tripText ? ctx.tripText : ''),
      '时段：早市从 ' + (P.am || '02:00') + '，午市从 ' + (P.noon || '10:30') + '，晚市从 ' + (P.pm || '16:00') + ' 开始。',
      '',
      '账上的数：',
      ctx.summary || '（暂无）',
      '',
      '看板（' + (ctx.boardRange || '近 30 天') + '）：',
      ctx.board || '（还没有足够的数）',
      '',
      '最近的账（编号|日期 时间|哪本账|内容|金额）：',
      ctx.recent || '（最近几天没记账）'
    ].filter(function (x, i, a) { return x !== '' || a[i - 1] !== ''; }).join('\n');
  }

  var AiCore = { normalize: normalize, parse: parse, systemPrompt: systemPrompt, toFen: toFen, okDate: okDate, PERIODS: PERIODS, LOAN: LOAN, GUIDE: GUIDE };
  root.AiCore = AiCore;
  if (typeof module !== 'undefined' && module.exports) module.exports = AiCore; // 给测试用
})(typeof window !== 'undefined' ? window : globalThis);
