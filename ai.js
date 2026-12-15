/*
 * ai.js —— AI 记账：说一句话，DeepSeek 帮你拆成一笔一笔的账。
 *   - 首页最上面有入口；点开是一个聊天页
 *   - AI 只负责“听懂”，记什么由 ai-core.js 检查；记上的每一笔都是一张卡片，能「删」能「改」
 *   - DeepSeek 的钥匙只存在这部手机里（单独的地方），不跟着备份文件发出去
 */
(function () {
  'use strict';
  var C = window.Calc, S = window.Store, A = window.App, Core = window.AiCore, I = window.Icons;
  var $ = A.$, esc = A.esc, yuan = A.yuan, ic = A.ic;

  var KEY = 'zhangben-ai-v1';             // 钥匙、模型、聊天记录：只在这部手机
  var DEF = { base: 'https://api.deepseek.com', model: 'deepseek-chat' };
  var MAX_MSGS = 80;
  var WEEK = '日一二三四五六';
  var EXAMPLES = ['早市卖了20碗中碗', '买肉花了200', '买菜35，打车12', '今天赚了多少'];

  // ---------- 本机设置 ----------
  function cfg() {
    var c = {};
    try { c = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { c = {}; }
    if (!Array.isArray(c.msgs)) c.msgs = [];
    return c;
  }
  function saveCfg(c) {
    if (c.msgs.length > MAX_MSGS) c.msgs = c.msgs.slice(-MAX_MSGS);
    try { localStorage.setItem(KEY, JSON.stringify(c)); } catch (e) { /* 存不下就算了 */ }
  }
  function hasKey() { return !!cfg().key; }
  function maskKey(k) { return k ? k.slice(0, 3) + '…' + k.slice(-4) : ''; }

  // ---------- 给 AI 看的“账本情况” ----------
  function pad(n) { return n < 10 ? '0' + n : String(n); }
  function context() {
    var st = A.settings(), td = A.today(), now = new Date(), recs = S.get().records, ci = A.costInfo();
    var L = window.Life.LIFE;
    var ctx = {
      today: td, weekday: '周' + WEEK.charAt(now.getDay()), nowHM: pad(now.getHours()) + ':' + pad(now.getMinutes()),
      periods: st.periods,
      products: st.products.filter(function (p) { return p.mode === 'sell' && p.skus.length; }).map(function (p) {
        return { id: p.id, name: p.name, unit: p.unit, skus: p.skus.map(function (s) { return { id: s.id, name: s.name, priceFen: s.priceFen }; }) };
      }),
      purchaseCats: A.PURCHASE_CATS.map(function (c) { return [c[0], c[1]]; }),
      lifeOut: L.out.map(function (c) { return [c[0], c[1]]; }),
      lifeIn: L.in.map(function (c) { return [c[0], c[1]]; })
    };
    // 账上的几个数：今天、本周的摊上，本月家里，借还
    var lines = [];
    try {
      var bd = A.bizToday(), R = C.summarizeRange(recs, st, bd, bd, ci.bySku, Date.now()), t = R.totals, d = R.days[0];
      var sold = [];
      if (d && d.bySku) Object.keys(d.bySku).forEach(function (k) {
        var f = C.findSku(st, k);
        if (f && d.bySku[k].qty) sold.push(f.product.name + (f.sku.name !== '默认' ? f.sku.name : '') + ' ' + d.bySku[k].qty + (f.product.unit || '份'));
      });
      lines.push('今天摊上：营业额 ' + yuan(t.revenueFen) + '，买东西 ' + yuan(t.purchaseFen) + '，经营利润 ' + yuan(t.realProfitFen) + (sold.length ? '，卖了 ' + sold.join('、') : '，还没卖'));
      var wk = C.rangeOf('week', bd), W = C.summarizeRange(recs, st, wk.from, wk.to, ci.bySku, Date.now()).totals;
      lines.push('本周摊上（' + wk.from + ' 起）：营业额 ' + yuan(W.revenueFen) + '，经营利润 ' + yuan(W.realProfitFen) + '，出摊 ' + W.operatingDays + ' 天');
      var Lm = C.summarizeLife(recs, td.slice(0, 7) + '-01', td);
      lines.push('本月家里：支出 ' + yuan(Lm.outFen) + '，收入 ' + yuan(Lm.inFen));
      var ln = C.loanSummary(recs);
      if (ln.owe.length) lines.push('我还欠：' + ln.owe.map(function (x) { return x.who + ' ' + yuan(x.fen); }).join('、'));
      if (ln.owed.length) lines.push('别人还欠我：' + ln.owed.map(function (x) { return x.who + ' ' + yuan(x.fen); }).join('、'));
    } catch (e) { /* 算不出就不给 */ }
    ctx.summary = lines.join('\n');
    return ctx;
  }

  // ---------- 联网问 DeepSeek ----------
  function ask(text, history) {
    var c = cfg(), ctx = context();
    var hist = history.slice(-6).map(function (m) { return (m.role === 'user' ? '用户：' : '你：') + (m.text || ''); }).join('\n');
    var user = (hist ? '前面说过（只作参考，不要重复记）：\n' + hist + '\n\n' : '') + '这次用户说：' + text;
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 45000);
    return fetch((c.base || DEF.base).replace(/\/+$/, '') + '/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + c.key },
      body: JSON.stringify({
        model: c.model || DEF.model,
        messages: [{ role: 'system', content: Core.systemPrompt(ctx) }, { role: 'user', content: user }],
        response_format: { type: 'json_object' }, temperature: 0.2, max_tokens: 1200, stream: false
      }),
      signal: ctrl ? ctrl.signal : undefined
    }).then(function (res) {
      clearTimeout(timer);
      if (!res.ok) return res.text().then(function (body) { throw { status: res.status, body: body }; });
      return res.json();
    }, function (e) {
      clearTimeout(timer);
      throw { net: true, abort: e && e.name === 'AbortError' };
    }).then(function (j) {
      var content = j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
      var obj = Core.parse(content);
      if (!obj) throw { parse: true };
      return { result: Core.normalize(obj, ctx), ctx: ctx };
    });
  }
  function errText(e) {
    e = e || {};
    if (e.parse) return '没太听懂，换个说法再说一遍试试。';
    if (e.net) {
      if (e.abort) return '等了太久没回音，网络可能不好，再试一次。';
      if (navigator.onLine === false) return '手机现在没网。没网时 AI 用不了，首页的按钮照样能记。';
      return '连不上 DeepSeek。可能是网络不好，也可能是这个网页被挡住了，连不过去。多试几次还不行，跟帮你弄账本的人说一声。';
    }
    if (e.status === 401) return 'DeepSeek 的钥匙不对，或者已经失效了。去「店铺」→「AI 记账」重新填一下。';
    if (e.status === 402) return 'DeepSeek 账户的余额不够了，去 DeepSeek 官网充一点再用。';
    if (e.status === 429) return '说得太快了，DeepSeek 让等一会儿，过一分钟再说。';
    if (e.status === 400 || e.status === 422) return 'DeepSeek 说请求不对（' + e.status + '）。如果改过「模型」，改回 deepseek-chat 试试。';
    if (e.status >= 500) return 'DeepSeek 那边太忙了，过一会儿再试。';
    return '出了点问题（' + (e.status || '未知') + '），再试一次。';
  }

  // ---------- 把整理好的几笔记进账本 ----------
  function bestSession(date) {
    var n = {};
    S.get().records.forEach(function (r) { if (!r.deleted && r.date === date && (r.type === 'sale' || r.type === 'extra')) n[r.session] = (n[r.session] || 0) + 1; });
    var k = Object.keys(n).sort(function (a, b) { return n[b] - n[a]; })[0];
    return k || 'pm';
  }
  function bizFields(it) {
    var td = A.bizToday();
    if (it.date === td || (it.date === A.today() && td === A.today())) {
      var per = it.period || C.periodOf(Date.now(), A.settings().periods);
      var f = window.Stall.saleFields({ mode: 'period', period: per }, 'ai');
      if (!f.error) { f.fields.periodManual = !!it.period; return f.fields; }
    }
    return { date: it.date, session: it.period || bestSession(it.date), periodManual: true, noTime: true, trip: '' };
  }
  function apply(items) {
    var st = A.settings(), ci = A.costInfo(), ids = [];
    items.forEach(function (it) {
      var r = null;
      if (it.kind === 'sale') {
        r = S.add(Object.assign({ type: 'sale', productId: it.productId, productName: it.productName, skuId: it.skuId, skuName: it.skuName,
          qty: it.qty, priceFen: it.priceFen, costFen: ci.bySku[it.skuId] || 0, via: 'ai' }, bizFields(it)));
      } else if (it.kind === 'income') {
        r = S.add(Object.assign({ type: 'extra', amountFen: it.amountFen, note: it.note, via: 'ai' }, bizFields(it)));
      } else if (it.kind === 'purchase') {
        var pr = st.products.filter(function (p) { return p.id === it.product; })[0];
        r = S.add({ type: 'purchase', date: it.date, category: it.cat, amountFen: it.amountFen, note: it.note,
          productId: pr ? pr.id : '', productName: pr ? pr.name : '', oneTime: it.product === '__once', via: 'ai' });
      } else if (it.kind === 'life') {
        r = S.add({ type: 'life', date: it.date, dir: it.dir, cat: it.cat, amountFen: it.amountFen, note: it.note, via: 'ai' });
      } else if (it.kind === 'loan') {
        r = S.add({ type: 'life', date: it.date, dir: it.dir, cat: it.cat, amountFen: it.amountFen, note: '', who: it.who, via: 'ai' });
      }
      if (r) ids.push(r.id);
    });
    return ids;
  }

  // ---------- 一笔账的卡片（每次都按账本里现在的样子画，改过就显示改过的） ----------
  function rec(id) { return S.get().records.filter(function (r) { return r.id === id; })[0]; }
  function dayText(date) {
    var td = A.today();
    if (date === td) return '今天';
    var p = date.split('-'), d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
    var y = new Date(); y.setDate(y.getDate() - 1);
    if (d.toDateString() === y.toDateString()) return '昨天';
    return Number(p[1]) + '月' + Number(p[2]) + '日';
  }
  function lifeCat(r) {
    var L = window.Life.LIFE, list = C.isLoan(r) ? L.loan : (r.dir === 'in' ? L.in : L.out);
    return list.filter(function (c) { return c[0] === r.cat; })[0] || list[list.length - 1];
  }
  function cardInfo(r) {
    var per = { am: '早市', noon: '午市', pm: '晚市' }, PI = { am: 'sunrise', noon: 'sun', pm: 'moon' };
    if (r.type === 'sale') {
      return { icon: I.forProduct(r.productName), tone: 'r', book: '摊上卖的', title: r.productName + (r.skuName && r.skuName !== '默认' ? '·' + r.skuName : ''),
        sub: r.qty + ' ' + A.unitOfProduct(r.productId) + ' · ' + (per[r.session] || '') + ' · ' + dayText(r.date), fen: r.qty * r.priceFen, isIn: true };
    }
    if (r.type === 'extra') {
      return { icon: PI[r.session] || 'pen', tone: 'o', book: '摊上营业额', title: '登记营业额' + (r.note ? '·' + r.note : ''),
        sub: (per[r.session] || '') + ' · ' + dayText(r.date), fen: r.amountFen, isIn: true };
    }
    if (r.type === 'purchase') {
      var c = A.PURCHASE_CATS.filter(function (x) { return x[0] === r.category; })[0] || ['other', '其他', 'pen'];
      return { icon: c[2], tone: 's', book: '摊上进货', title: A.purchaseText(r),
        sub: (r.oneTime ? '一次性 · ' : r.productName ? '算给' + r.productName + ' · ' : '') + dayText(r.date), fen: r.amountFen, isIn: false };
    }
    var lc = lifeCat(r);
    if (C.isLoan(r)) {
      var who = r.who || '别人';
      var t = { borrow: '借了 ' + who + ' 的钱', repay: '还了 ' + who + ' 的钱', lend: who + ' 借了我的钱', collect: who + ' 还了我的钱' }[r.cat];
      return { icon: lc[2], tone: lc[3], book: '借还', title: t, sub: '不计收支 · ' + dayText(r.date), fen: r.amountFen, isIn: r.dir === 'in', loan: true };
    }
    return { icon: lc[2], tone: lc[3], book: '家里' + (r.dir === 'in' ? '收入' : '支出'), title: lc[1] + (r.note ? '·' + r.note : ''),
      sub: dayText(r.date), fen: r.amountFen, isIn: r.dir === 'in' };
  }
  function cardHtml(id, mi) {
    var r = rec(id);
    if (!r) return '';
    var f = cardInfo(r), gone = !!r.deleted;
    return '<div class="ai-rec' + (gone ? ' gone' : '') + '">' +
      '<span class="cb t-' + f.tone + '">' + ic(f.icon, 22) + '</span>' +
      '<div class="ar-main"><small class="ar-book">' + f.book + '</small><b>' + esc(f.title) + '</b><small>' + esc(f.sub) + '</small></div>' +
      '<span class="ar-amt' + (f.isIn && !f.loan ? ' up' : '') + (f.loan ? ' loan' : '') + '">' + (f.isIn ? '+' : '-') + C.fmt(f.fen) + '</span>' +
      (gone ? '<div class="ar-acts"><span class="ar-gone">已删除</span><button type="button" data-aiundo="' + id + '">找回来</button></div>'
        : '<div class="ar-acts"><button type="button" data-aidel="' + id + '" aria-label="删掉这一笔">' + ic('trash', 18) + '删</button>' +
          '<button type="button" data-aiedit="' + id + '" aria-label="改这一笔">' + ic('edit', 18) + '改</button></div>') +
      '</div>';
  }

  // ---------- 聊天页 ----------
  var busy = false, setup = false;   // setup：正在换钥匙（旧钥匙先留着，新的试通了才换）
  function chatReady() { return hasKey() && !setup; }
  function isOpen() { return !!$('aiPage'); }
  function open() {
    if (isOpen()) return;
    var box = document.createElement('div');
    box.className = 'ai-page'; box.id = 'aiPage';
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'AI 记账');
    document.body.appendChild(box);
    document.body.classList.add('ai-open');
    draw();
    history.pushState && history.pushState({ ai: 1 }, '');
    var ta = $('aiText'); if (ta) ta.focus();   // 直接弹出键盘，点上面的话筒就能说
  }
  function close() {
    var box = $('aiPage'); if (!box) return;
    box.remove(); document.body.classList.remove('ai-open'); setup = false;
    A.refresh();
  }
  window.addEventListener('popstate', function () { if (isOpen()) close(); });

  function draw() {
    var box = $('aiPage'); if (!box) return;
    var keep = $('aiText') ? $('aiText').value : '';
    box.innerHTML =
      '<div class="ai-head"><button class="ai-back" id="aiBack" aria-label="返回">' + ic('chevL', 24) + '</button>' +
        '<div class="ai-title">' + I.mascot(30) + '<b>AI 记账</b></div>' +
        '<button class="ai-set" id="aiSet" aria-label="AI 记账设置">' + ic('gear', 22) + '</button></div>' +
      '<div class="ai-body" id="aiBody"></div>' +
      (chatReady() ?
        '<div class="ai-foot">' +
          '<div class="ai-chips" id="aiChips"><button type="button" data-aimanual="1">' + ic('pen', 16) + '手动记一笔</button>' +
            EXAMPLES.map(function (t) { return '<button type="button" data-aiex="' + esc(t) + '">' + esc(t) + '</button>'; }).join('') + '</div>' +
          '<div class="ai-input"><textarea id="aiText" rows="1" maxlength="200" enterkeyhint="send" placeholder="说一句或打字，比如：买肉花了200" aria-label="想记什么"></textarea>' +
            '<button class="ai-send" id="aiSend" aria-label="发送">' + ic('send', 22) + '</button></div>' +
          '<div class="ai-note">' + ic('mic', 14) + '点输入法上的话筒，直接说话就行。说的话会发给 DeepSeek。</div>' +
        '</div>' : '');
    renderBody();
    var ta = $('aiText');
    if (ta) {
      ta.value = keep;
      ta.oninput = function () { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 120) + 'px'; };
      ta.onkeydown = function (e) { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } };
    }
  }

  function renderBody() {
    var body = $('aiBody'); if (!body) return;
    if (!chatReady()) { body.innerHTML = setupHtml(); bindSetup(); return; }
    var c = cfg(), html = '';
    html += bubbleAi('想记什么，直接说。比如「早市卖了 20 碗中碗」「买肉花了 200」「买菜 35」。<br>说完我帮你记上，每一笔都有卡片，记错了点「删」或「改」。', -1);
    c.msgs.forEach(function (m, i) {
      if (m.role === 'user') { html += '<div class="ai-msg me"><div class="ai-bub">' + esc(m.text) + '</div></div>'; return; }
      var inner = '';
      if (m.text) inner += '<div class="ai-bub' + (m.err ? ' err' : '') + '">' + esc(m.text) +
        (m.retry ? '<button type="button" class="ai-retry" data-airetry="' + i + '">再试一次</button>' : '') + '</div>';
      if (m.ids && m.ids.length) inner += '<div class="ai-recs">' + m.ids.map(function (id) { return cardHtml(id, i); }).join('') + '</div>';
      if (m.skipped && m.skipped.length) inner += '<div class="ai-bub warn">没记的：' + m.skipped.map(esc).join('；') + '</div>';
      if (m.ask) inner += '<div class="ai-bub ask">' + esc(m.ask) + '</div>';
      html += '<div class="ai-msg">' + avatar() + '<div class="ai-col">' + inner + '</div></div>';
    });
    if (busy) html += '<div class="ai-msg">' + avatar() + '<div class="ai-col"><div class="ai-bub typing"><i></i><i></i><i></i><span>正在记…</span></div></div></div>';
    body.innerHTML = html;
    body.scrollTop = body.scrollHeight;
  }
  function avatar() { return '<span class="ai-av">' + I.mascot(30) + '</span>'; }
  function bubbleAi(html) { return '<div class="ai-msg">' + avatar() + '<div class="ai-col"><div class="ai-bub">' + html + '</div></div></div>'; }

  // ---------- 第一次用：填 DeepSeek 的钥匙 ----------
  function setupHtml() {
    return '<div class="card ai-setup"><div class="card-title">' + ic('spark', 20) + '先连上 DeepSeek</div>' +
      '<ol class="ai-steps">' +
        '<li>用浏览器打开 <b>platform.deepseek.com</b>，用手机号注册、登录</li>' +
        '<li>在「充值」里先充一点钱（按用多少扣多少）</li>' +
        '<li>点「API keys」→「创建 API key」，复制那一串 <b>sk-</b> 开头的字</li>' +
        '<li>粘贴到下面，点「保存并试一下」</li></ol>' +
      '<div class="field"><label for="aiKey">DeepSeek 的钥匙（API key）</label><input id="aiKey" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="sk-…"></div>' +
      (hasKey() ? '<p class="ai-priv">现在用的是 ' + esc(maskKey(cfg().key)) + '，新的试通了才会换掉。</p>' : '') +
      '<button class="btn btn-red big wide" id="aiKeyOk">保存并试一下</button>' +
      '<p class="ai-priv">钥匙只存在这部手机里，导出备份时不会带上。你说的话和账上的几个数（今天卖了多少等）会发给 DeepSeek 来帮你理解；DeepSeek 按用量收费。</p></div>';
  }
  function bindSetup() {
    var b = $('aiKeyOk'); if (!b) return;
    b.onclick = function () {
      var k = ($('aiKey').value || '').trim().replace(/\s+/g, '');
      if (!/^sk-[A-Za-z0-9_\-]{10,}$/.test(k)) { A.toast('钥匙应该是 sk- 开头的一长串字'); $('aiKey').focus(); return; }
      b.disabled = true; b.textContent = '正在试…';
      testKey(k).then(function () {
        var c = cfg(); c.key = k; saveCfg(c); setup = false;
        A.toast('连上了，可以说话记账了');
        draw();
      }, function (e) {
        b.disabled = false; b.textContent = '保存并试一下';
        A.toast(errText(e), 6000);
      });
    };
  }
  function testKey(k) {
    var c = cfg();
    return fetch((c.base || DEF.base).replace(/\/+$/, '') + '/chat/completions', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + k },
      body: JSON.stringify({ model: c.model || DEF.model, messages: [{ role: 'user', content: '回一个字：好' }], max_tokens: 5, stream: false })
    }).then(function (res) {
      if (!res.ok) throw { status: res.status };
      return true;
    }, function () { throw { net: true }; });
  }

  // ---------- 说一句 ----------
  function send(textArg) {
    var ta = $('aiText');
    var text = (textArg !== undefined ? textArg : (ta ? ta.value : '')).trim();
    if (!text || busy) return;
    var c = cfg();
    var history = c.msgs.filter(function (m) { return !m.err; });
    if (textArg === undefined) { c.msgs.push({ role: 'user', text: text }); saveCfg(c); }
    if (ta && textArg === undefined) { ta.value = ''; ta.style.height = 'auto'; }
    busy = true; renderBody();
    ask(text, history).then(function (out) {
      busy = false;
      var r = out.result, ids = apply(r.items);
      var m = { role: 'ai', text: r.reply || (ids.length ? '记好了。' : ''), ids: ids, skipped: r.skipped, ask: r.ask };
      if (!m.text && !ids.length && !r.ask && !r.skipped.length) m.text = '没听出要记什么。可以说「买肉花了 200」这样。';
      var c2 = cfg(); c2.msgs.push(m); saveCfg(c2);
      if (ids.length && navigator.vibrate) navigator.vibrate(25);
      renderBody(); A.refresh();
    }, function (e) {
      busy = false;
      var c2 = cfg(); c2.msgs.push({ role: 'ai', text: errText(e), err: true, retry: text }); saveCfg(c2);
      renderBody();
    });
  }

  // 卖货卡片的「改」：改份数、时段（买的东西、营业额、家里的账用「+」那个改一笔）
  function editSale(r) {
    var per = { am: '早市', noon: '午市', pm: '晚市' }, unit = A.unitOfProduct(r.productId), session = r.session;
    A.openSheet('<h3>改一笔：' + esc(r.productName + (r.skuName && r.skuName !== '默认' ? '·' + r.skuName : '')) + '</h3>' +
      '<div class="field"><label for="aiQty">卖了几' + esc(unit) + '</label><input id="aiQty" inputmode="numeric" autocomplete="off" value="' + r.qty + '"></div>' +
      '<div class="field"><label>哪个时段</label><div class="chips" id="aiPer">' + C.PERIOD_KEYS.map(function (k) {
        return '<button type="button" data-p="' + k + '"' + (k === session ? ' class="on"' : '') + '>' + per[k] + '</button>';
      }).join('') + '</div></div>' +
      '<div class="row2"><button class="btn btn-ghost big" id="aiQc">取消</button><button class="btn btn-red big" id="aiQok">改好了</button></div>');
    $('aiPer').onclick = function (e) {
      var b = e.target.closest('[data-p]'); if (!b) return;
      session = b.dataset.p;
      this.querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x === b); });
    };
    $('aiQc').onclick = A.closeSheet;
    $('aiQok').onclick = function () {
      var q = Number($('aiQty').value);
      if (!(q >= 1 && q <= 9999 && Math.floor(q) === q)) { A.toast('请填 1 以上的整数'); return; }
      var back = { qty: r.qty, session: r.session, periodManual: r.periodManual };
      S.update(r.id, { qty: q, session: session, periodManual: true });
      A.closeSheet(); renderBody(); A.refresh();
      A.toast('改好了', 5000, { label: '撤销', fn: function () { S.update(r.id, back); renderBody(); A.refresh(); } });
    };
  }

  document.addEventListener('click', function (e) {
    var box = $('aiPage'); if (!box || !box.contains(e.target)) return;
    var b;
    if (e.target.closest('#aiBack')) { if (history.state && history.state.ai) history.back(); else close(); return; }
    if (e.target.closest('#aiSet')) { if (history.state && history.state.ai) history.back(); else close(); A.show('shop'); setTimeout(function () { var cc = $('aiCard'); if (cc) cc.scrollIntoView({ block: 'center' }); }, 60); return; }
    if (e.target.closest('#aiSend')) { send(); return; }
    if ((b = e.target.closest('[data-aiex]'))) { var ta = $('aiText'); ta.value = b.dataset.aiex; ta.focus(); return; }
    if (e.target.closest('[data-aimanual]')) { window.Life.open(); return; }
    if ((b = e.target.closest('[data-airetry]'))) {
      var c = cfg(), i = Number(b.dataset.airetry), m = c.msgs[i];
      if (m && m.retry) { var t = m.retry; c.msgs.splice(i, 1); saveCfg(c); send(t); }
      return;
    }
    if ((b = e.target.closest('[data-aidel]'))) {
      var id = b.dataset.aidel, r = rec(id); if (!r || r.deleted) return;
      var txt = cardInfo(r).title;
      S.remove(id); renderBody(); A.refresh();
      A.toast('已删除 ' + txt, 5000, { label: '撤销', fn: function () { S.restore(id); renderBody(); A.refresh(); } });
      return;
    }
    if ((b = e.target.closest('[data-aiundo]'))) { S.restore(b.dataset.aiundo); renderBody(); A.refresh(); A.toast('找回来了'); return; }
    if ((b = e.target.closest('[data-aiedit]'))) {
      var r2 = rec(b.dataset.aiedit); if (!r2 || r2.deleted) return;
      if (r2.type === 'sale') editSale(r2); else window.Life.edit(r2);
    }
  });

  // ---------- 首页入口 ----------
  function renderEntry() {
    var el = $('aiEntry'); if (!el) return;
    el.innerHTML = '<span class="ae-av">' + I.mascot(44) + '</span>' +
      '<span class="ae-main"><b>说一句，帮你记账</b><small>' + (hasKey() ? '例：早市卖了 20 碗中碗，买肉 200' : '用 DeepSeek，第一次用先连上') + '</small></span>' +
      '<span class="ae-mic">' + ic('mic', 22) + '</span>';
  }
  var ent = $('aiEntry');
  if (ent) ent.addEventListener('click', open);

  // ---------- 「店铺」里的设置卡片 ----------
  function renderShopCard() {
    var el = $('aiCard'); if (!el) return;
    var c = cfg();
    el.innerHTML = '<div class="card-title">' + ic('spark', 20) + 'AI 记账' +
      A.tip('用 DeepSeek 听懂你说的话，拆成一笔一笔记上。钥匙只存在这部手机里，导出备份不会带上；换手机要重新填。DeepSeek 按用量收费。') + '</div>' +
      '<div class="bk-row"><span>DeepSeek 钥匙</span><b>' + (c.key ? esc(maskKey(c.key)) : '还没填') + '</b></div>' +
      '<div class="row2"><button class="btn btn-ghost" data-ai="key">' + (c.key ? '换钥匙' : '去填钥匙') + '</button>' +
        '<button class="btn btn-ghost" data-ai="clear"' + (c.msgs.length ? '' : ' disabled') + '>清空聊天</button></div>' +
      (c.key ? '<button class="link-btn wide-link" data-ai="forget">不用了，删掉钥匙</button>' : '') +
      '<details class="ai-adv"><summary>高级（一般不用动）</summary>' +
        '<div class="field"><label for="aiModel">模型</label><input id="aiModel" autocomplete="off" spellcheck="false" value="' + esc(c.model || DEF.model) + '"></div>' +
        '<div class="field"><label for="aiBase">接口地址</label><input id="aiBase" autocomplete="off" spellcheck="false" inputmode="url" value="' + esc(c.base || DEF.base) + '"></div>' +
      '</details>';
    el.querySelectorAll('[data-ai]').forEach(function (b) {
      b.onclick = function () {
        var c2 = cfg(), act = b.dataset.ai;
        if (act === 'key') { open(); setup = true; draw(); }
        else if (act === 'clear') { c2.msgs = []; saveCfg(c2); A.toast('聊天记录清空了（记上的账还在）'); renderShopCard(); }
        else if (act === 'forget') { if (!confirm('删掉这部手机里的 DeepSeek 钥匙？')) return; delete c2.key; saveCfg(c2); A.toast('钥匙删掉了'); renderShopCard(); renderEntry(); }
      };
    });
    ['aiModel', 'aiBase'].forEach(function (idn) {
      $(idn).onchange = function () {
        var c3 = cfg(), v = this.value.trim();
        if (idn === 'aiModel') c3.model = v || DEF.model;
        else {
          if (v && !/^https:\/\/[^\s]+$/.test(v)) { A.toast('接口地址要以 https:// 开头'); this.value = c3.base || DEF.base; return; }
          c3.base = v || DEF.base;
        }
        saveCfg(c3); A.toast('已保存');
      };
    });
  }

  window.AI = {
    open: open, close: close, isOpen: isOpen, renderEntry: renderEntry, renderShopCard: renderShopCard,
    refresh: function () { renderEntry(); if (isOpen()) renderBody(); }
  };
  renderEntry();
})();
