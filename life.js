/*
 * life.js —— 中间的「+」：记一笔（生活账 / 经营账都在这里记），以及账本页里的「生活账本」
 *
 * 生活账的记录长这样：{ type: 'life', date, dir: 'out'|'in', cat, sub（小标签，可以没有）, amountFen, note, who（借还才有：跟谁） }
 * 它不会算进摆摊的利润（calc.js 的 summarizeRange 会跳过它）。
 * 经营账从这里记，和首页的快捷按钮记的是同一种记录：买东西 → purchase（只写买了什么、多少钱），营收 → extra（一共收了 / 另外多收的）。
 */
(function () {
  'use strict';
  var C = window.Calc, S = window.Store, A = window.App, K = window.Check;
  var $ = A.$, esc = A.esc, yuan = A.yuan, ic = A.ic;
  var WEEK = '日一二三四五六';

  // [编号, 名字, 图标, 颜色]   颜色：o 橙 r 红 b 蓝 p 紫 k 粉 n 棕 y 金 s 灰（不用绿色：绿色在账本里表示亏）
  var LIFE = {
    out: [
      ['food', '餐饮', 'meal', 'o'], ['veg', '买菜', 'veg', 'y'], ['fruit', '水果零食', 'fruit', 'k'], ['bus', '交通', 'bus', 'b'],
      ['shop', '购物', 'bag', 'p'], ['daily', '日用品', 'daily', 'b'], ['clothes', '衣服', 'shirt', 'k'], ['utility', '水电燃气', 'bolt', 'y'],
      ['phone', '话费网费', 'phone', 's'], ['house', '住房', 'house', 'n'], ['med', '看病买药', 'med', 'r'], ['kid', '孩子', 'kid', 'o'],
      ['study', '学习', 'study', 'b'], ['gift', '人情', 'gift', 'r'], ['hongbao', '发红包', 'hongbao', 'r'], ['fun', '娱乐', 'fun', 'p'],
      ['mahjong', '麻将', 'tile', 'n'], ['wine', '烟酒', 'wine', 'p'], ['pet', '宠物', 'paw', 'n'], ['trip', '旅行', 'trip', 'b'],
      ['other', '其他', 'dots', 's']
    ],
    in: [
      ['salary', '工资', 'wallet', 'r'], ['biz', '生意', 'store', 'o'], ['parttime', '兼职', 'bike', 'b'], ['invest', '理财', 'rise', 'p'],
      ['hongbao', '收红包', 'hongbao', 'r'], ['gift', '人情', 'gift', 'k'], ['reimburse', '报销', 'receipt', 's'], ['refund', '退款', 'back', 'b'],
      ['second', '卖二手', 'tag', 'n'], ['mahjong', '麻将', 'tile', 'n'], ['other', '其他', 'dots', 's']
    ],
    // 借还：单独一页，四个大按钮。最后一项是钱的方向（in 钱进来 / out 钱出去）
    loan: [
      ['borrow', '我借了别人的钱', 'coinIn', 'p', 'in'], ['repay', '我还了别人的钱', 'coinOut', 'p', 'out'],
      ['lend', '别人借了我的钱', 'iouOut', 'b', 'out'], ['collect', '别人还了我的钱', 'iouIn', 'b', 'in']
    ]
  };
  // 每个分类自带的小标签，记的时候点一下就行。家里人可以自己加、自己删（存在 settings.subs）
  var SUBS = {
    'out|food': ['早饭', '午饭', '晚饭', '夜宵', '奶茶', '外卖', '请客'], 'out|veg': ['猪肉', '鱼虾', '青菜', '鸡蛋', '豆制品', '米面油'], 'out|fruit': ['水果', '零食', '饮料', '牛奶'],
    'out|bus': ['公交地铁', '打车', '加油', '停车', '充电', '车票'], 'out|shop': ['网购', '家电', '家具', '手机'], 'out|daily': ['纸巾', '洗衣液', '洗漱', '厨房用的'],
    'out|clothes': ['衣服', '鞋子', '内衣袜子', '孩子的'], 'out|utility': ['电费', '水费', '燃气'], 'out|phone': ['话费', '宽带', '会员'], 'out|house': ['房租', '房贷', '物业', '维修'],
    'out|med': ['看病', '买药', '体检', '牙科'], 'out|kid': ['学费', '补习', '零花钱', '玩具', '奶粉'], 'out|study': ['书', '课程', '文具'], 'out|gift': ['结婚', '满月', '生日', '乔迁', '白事', '看望'],
    'out|hongbao': ['过年', '生日', '孩子', '老人'], 'out|fun': ['聚会', '唱歌', '电影', '游戏'], 'out|wine': ['烟', '酒'], 'out|pet': ['吃的', '看病', '用品'], 'out|trip': ['住宿', '车票', '门票', '吃饭'],
    'in|salary': ['工资', '奖金', '补贴'], 'in|hongbao': ['过年', '生日'], 'in|gift': ['结婚', '满月', '生日'], 'in|invest': ['利息', '分红']
  };
  function subsMap() { var st = A.settings(); return st.subs || (st.subs = {}); }
  /** 这个分类的小标签：最近半年用得多的在前（raw：按原来的顺序，改的时候用） */
  function subsOf(dir, cat, raw) {
    var k = dir + '|' + cat, l = (subsMap()[k] || SUBS[k] || []).slice(), n = {}, from = addDays(A.today(), -180);
    if (raw) return l;
    S.get().records.forEach(function (r) { if (!r.deleted && r.type === 'life' && r.dir === dir && r.cat === cat && r.sub && r.date >= from) n[r.sub] = (n[r.sub] || 0) + 1; });
    return l.map(function (x, i) { return [x, n[x] || 0, i]; }).sort(function (a, b) { return b[1] - a[1] || a[2] - b[2]; }).map(function (x) { return x[0]; });
  }
  function setSubs(dir, cat, list) { subsMap()[dir + '|' + cat] = list; S.save(); }
  function subTag(t) { return t ? '<span class="sbt">' + esc(t) + '</span>' : ''; }
  var LOAN_ASK = { borrow: '跟谁借的？写名字', repay: '还给谁？写名字', lend: '谁借的？写名字', collect: '谁还的？写名字' };
  function loanPhrase(cat, who) {
    who = String(who || '').trim() || '别人';
    return { borrow: '借了 ' + who + ' 的钱', repay: '还了 ' + who + ' 的钱', lend: who + ' 借了我的钱', collect: who + ' 还了我的钱' }[cat];
  }
  /** 人名标签：椭圆底 + 名字最后一个字当头像，同一个人颜色不变 */
  function personTag(who) {
    var w = String(who || '').trim(), none = !w || w === '没写名字', n = 0;
    for (var i = 0; i < w.length; i++) n = (n * 37 + w.charCodeAt(i) * 7) % 1009;
    return '<span class="man ' + (none ? 'pn' : 'p' + n % 6) + '" data-a="' + (none ? '?' : esc(Array.from(w).pop())) + '"><span>' + esc(none ? '没写名字' : w) + '</span></span>';
  }
  function loanHtml(cat, who) {
    var t = personTag(who);
    return { borrow: '借了' + t + '的钱', repay: '还了' + t + '的钱', lend: t + '借了我的钱', collect: t + '还了我的钱' }[cat];
  }
  function loanDir(cat) { return cat === 'borrow' || cat === 'collect' ? 'in' : 'out'; }
  // 营收：一天一个总数，或者另外多收的一笔（没点的现金、卖了别的）
  var BIZ_IN = [['total', '一共收了', 'receipt', 'r'], ['more', '另外多收的', 'coinIn', 'o']];
  function buying() { return E && E.book === 'biz' && E.dir === 'out'; }
  /** 一个账本一个方向的分类：自带的 + 家里人自己加的（「其他」永远在最后）。all = 连藏起来的也要（显示老账用） */
  function catsOf(book, dir, all) {
    if (book !== 'life') return dir === 'in' ? BIZ_IN : [];
    var base = LIFE[dir];
    if (dir === 'loan') return base;
    return base.slice(0, base.length - 1).concat(A.customCats(dir, all), [base[base.length - 1]]);
  }
  function findCat(book, dir, id) {
    var list = catsOf(book, dir, true);
    var hit = list.filter(function (c) { return c[0] === id; })[0];
    if (!hit && book === 'life') hit = LIFE.loan.filter(function (c) { return c[0] === id; })[0];
    return hit || list[list.length - 1] || ['', '', 'bag', 's'];
  }
  function catBubble(c, size) {
    return A.cb(c[2], c[3], size || 26);
  }

  // ---------- 日期 ----------
  function pad(n) { return n < 10 ? '0' + n : String(n); }
  function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function addDays(date, n) {
    var p = date.split('-'), d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]) + n);
    return ymd(d);
  }
  function dateLabel(date, withWeek) {
    var td = A.today();
    if (date === td) return '今天';
    if (date === addDays(td, -1)) return '昨天';
    if (date === addDays(td, -2)) return '前天';
    var p = date.split('-'), d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
    var s = (p[0] !== td.slice(0, 4) ? p[0] + '年' : '') + Number(p[1]) + '月' + Number(p[2]) + '日';
    return withWeek ? s + ' 周' + WEEK.charAt(d.getDay()) : s;
  }
  function dayHead(date) {
    var p = date.split('-'), d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
    var rel = dateLabel(date);
    var md = Number(p[1]) + '月' + Number(p[2]) + '日';
    return (rel.indexOf('月') < 0 ? rel + ' · ' : '') + md + ' 周' + WEEK.charAt(d.getDay());
  }

  // =====================================================
  //  记一笔（全屏面板）
  // =====================================================
  var E = null;        // 正在记的这一笔
  var lastCat = {};    // 每个账本、每个方向上次选的分类
  var lastBook = '';   // 上次记到哪个账本；刚打开时：家里的账记过就先开生活账本，从来没记过就开经营账本

  function open(opt) {
    opt = opt || {};
    A.hideToast();   // 提示条在最上面，别挡住这里的「生活账本 / 经营账本」
    E = { sub: '', book: opt.book || lastBook || (S.get().records.some(function (r) { return !r.deleted && r.type === 'life'; }) ? 'life' : 'biz'), dir: 'out', cat: null, expr: '', date: A.today(), note: '', who: '', kind: null, bcat: '' };
    if (E.book === 'biz') E.date = A.bizToday();
    if (opt.date) E.date = opt.date;
    if (opt.dir) E.dir = opt.dir;
    pickDefaultCat();
    if (opt.cat) E.cat = opt.cat;
    if (opt.who) E.who = opt.who;
    var r = opt.edit;
    if (r) {
      // 改一笔：把原来的金额、分类、日期、备注都填好。记错账本的，点上面直接换过去（营收那几种不能换）
      E.editId = r.id; E.expr = C.fmt(r.amountFen); E.date = r.date; E.note = r.note || '';
      if (r.type === 'life') { E.book = 'life'; E.dir = C.isLoan(r) ? 'loan' : (r.dir === 'in' ? 'in' : 'out'); E.cat = r.cat; E.who = r.who || ''; E.sub = r.sub || ''; }
      else if (r.type === 'purchase') { E.book = 'biz'; E.dir = 'out'; E.bcat = r.category; E.kind = r.oneTime ? 'once' : 'use'; if (!E.note) E.note = A.catName(r.category); }
      else if (r.type === 'extra') { E.book = 'biz'; E.dir = 'in'; E.cat = r.total ? 'total' : 'more'; }
      E.old = JSON.parse(JSON.stringify(r));
    }
    var box = document.createElement('div');
    box.className = 'entry'; box.id = 'entry';
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', E.editId ? '改一笔' : '记一笔');
    document.body.appendChild(box);
    document.body.classList.add('entry-open');
    draw();
  }
  function close() {
    var box = $('entry'); if (box) box.remove();
    document.body.classList.remove('entry-open');
    E = null;
  }
  function pickDefaultCat() {
    if (buying()) { E.cat = ''; E.kind = null; E.bcat = ''; E.bname = ''; return; }
    var key = E.book + E.dir;
    var list = catsOf(E.book, E.dir), last = lastCat[key];
    E.cat = E.book === 'life' && last && list.some(function (c) { return c[0] === last; }) ? last : list[0][0];
  }
  /** 买的这样算材料还是工具大件：自己点过就按点的，没点过按名字猜 */
  function kindOf() { return E.kind || (A.isOnce(E.note) ? 'once' : 'use'); }
  /** 名字是从格子里点的：后面补了「5 斤」也还算那一格 */
  function onTile(name) { return sameName(name, E.note) || (E.bname === name && String(E.note).trim().indexOf(name) === 0); }
  function sameName(a, b) { return String(a || '').replace(/\s+/g, '') === String(b || '').replace(/\s+/g, ''); }

  function draw() {
    var box = $('entry'); if (!box) return;
    var cats = catsOf(E.book, E.dir), buy = buying();
    var html =
      '<div class="en-head">' +
        '<button class="en-close" id="enClose" aria-label="关闭">' + ic('x', 22) + '</button>' +
        (E.editId && E.old.type === 'extra' ? '<div class="en-title">改一笔<small>经营账本</small></div>' :
        '<div class="en-book" role="tablist" aria-label="记到哪个账本">' +
          '<button data-book="life" role="tab" aria-selected="' + (E.book === 'life') + '"' + (E.book === 'life' ? ' class="on"' : '') + '>生活账本</button>' +
          '<button data-book="biz" role="tab" aria-selected="' + (E.book === 'biz') + '"' + (E.book === 'biz' ? ' class="on"' : '') + '>经营账本</button>' +
        '</div>') +
      '</div>' +
      // 改一笔时：支出、收入、借还随便换（记错地方了）；经营账只有「买东西」，不出这一排
      (E.editId && E.book === 'biz' ? '' :
      '<div class="en-dir" role="tablist" aria-label="支出还是收入">' +
        '<button data-dir="out" role="tab" aria-selected="' + (E.dir === 'out') + '"' + (E.dir === 'out' ? ' class="on"' : '') + '>' + (E.book === 'biz' ? '买东西' : '支出') + '</button>' +
        '<button data-dir="in" role="tab" aria-selected="' + (E.dir === 'in') + '"' + (E.dir === 'in' ? ' class="on"' : '') + '>' + (E.book === 'biz' ? '营收' : '收入') + '</button>' +
        (E.book === 'life' ? '<button data-dir="loan" role="tab" aria-selected="' + (E.dir === 'loan') + '"' + (E.dir === 'loan' ? ' class="on"' : '') + '>借还</button>' : '') +
      '</div>') +
      (E.dir === 'loan' ? loanGrid() : buy ?
      // 买东西：点一下就填好名字，后面还能补「5 斤」；没有的在下面写，或者点「添加」
      buyGrid() :
      '<div class="en-cats' + (cats.length <= 6 ? ' few' : '') + '" id="enCats">' + cats.map(function (c) {
        return '<button class="en-cat' + (c[0] === E.cat ? ' on' : '') + '" data-cat="' + c[0] + '" aria-pressed="' + (c[0] === E.cat) + '">' +
          catBubble(c) + '<span>' + esc(c[1]) + '</span></button>';
      }).join('') +
      (E.book === 'life' ? '<button class="en-cat en-add" id="enAddCat" aria-label="自己加一个分类"><span class="cb">' + ic('plus', 24) + '</span><span>添加</span></button>' : '') +
      '</div>') +
      '<div class="en-pad">' +
        '<div class="en-amt">' +
          '<span class="en-cn" id="enCn"></span>' +
          '<span class="en-num ' + (E.dir === 'in' ? 'in' : 'out') + '"><b id="enAmt"></b><small id="enEq"></small></span>' +
        '</div>' +
        '<div class="en-meta">' +
          '<button class="en-date" id="enDate">' + ic('cal', 18) + '<span id="enDateT"></span></button>' +
          '<input id="enNote" type="text" autocomplete="off" aria-label="' + (E.dir === 'loan' ? '跟谁' : buy ? '买了什么' : '备注') + '" maxlength="' + (E.dir === 'loan' ? 12 : 40) + '">' +
        '</div>' +
        (E.dir === 'loan' ? '<div class="en-for" id="enWho"></div>' : '') +
        (E.book === 'life' && E.dir !== 'loan' ? '<div class="en-for en-subs" id="enSubs" role="group" aria-label="小标签"></div>' : '') +
        (buy ? '<div class="en-for" id="enFor"><span>算作' + A.tip(A.KIND_TIP) + '</span>' +
            '<button data-kind="use">材料</button><button data-kind="once">工具大件</button></div>' : '') +
        (E.book === 'biz' && E.dir === 'in' ? '<div class="en-tip" id="enTip"></div>' : '') +
        '<div class="keys" id="enKeys">' +
          ['1', '2', '3', 'del', '4', '5', '6', '+', '7', '8', '9', '-', 'again', '0', '.', 'ok'].map(function (k) {
            if (k === 'del') return '<button data-k="del" aria-label="删掉一位">' + ic('del', 26) + '</button>';
            if (k === 'again') return E.editId ? '<button data-k="delete" class="k-del">删除</button>' : '<button data-k="again" class="k-again">再记</button>';
            if (k === 'ok') return '<button data-k="ok" class="k-ok">' + (E.editId ? '改好了' : '完成') + '</button>';
            if (k === '-') return '<button data-k="-" aria-label="减">−</button>';
            if (k === '+') return '<button data-k="+" aria-label="加">+</button>';
            return '<button data-k="' + k + '">' + k + '</button>';
          }).join('') +
        '</div>' +
      '</div>';
    box.innerHTML = html;
    var note = $('enNote');
    note.value = E.dir === 'loan' ? E.who : E.note;
    note.oninput = function () {
      if (E.dir === 'loan') { E.who = note.value; markWho(); } else { E.note = note.value; if (buying()) { if (!E.editId && !(E.bname && onTile(E.bname))) E.bcat = ''; refreshPad(); } }
    };
    refreshPad();
    var on = box.querySelector('.en-cat.on');
    if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest' });
  }

  function buyGrid() {
    var T = A.buyTiles();
    function tiles(list) {
      return list.map(function (x) {
        return '<button class="en-cat" data-bname="' + esc(x[0]) + '" data-bcat="' + esc(x[2] || '') + '" aria-pressed="false">' + A.cb(x[1], 's', 26) + '<span>' + esc(x[0]) + '</span></button>';
      }).join('');
    }
    var add = '<button class="en-cat en-add" id="enAddCat" aria-label="自己加一样常买的"><span class="cb">' + ic('plus', 24) + '</span><span>添加</span></button>';
    return '<div class="en-cats" id="enCats">' + tiles(T.use) + add + '<div class="lg-h">工具大件 · 买一次用很久的</div>' + tiles(T.once) + '</div>';
  }
  // 借还页：分两组的四个大按钮，写清钱是进来还是出去
  function loanGrid() {
    function btn(c) {
      var on = c[0] === E.cat;
      return '<button class="loan-btn t-' + c[3] + (on ? ' on' : '') + '" data-cat="' + c[0] + '" aria-pressed="' + on + '">' +
        catBubble(c, 24) + '<span class="lb-t">' + c[1] + '</span>' +
        '<span class="lb-d ' + c[4] + '">' + (c[4] === 'in' ? '钱进来' : '钱出去') + '</span></button>';
    }
    var Lo = LIFE.loan;
    return '<div class="en-cats loan-grid" id="enCats">' +
      '<div class="lg-h">我找别人借</div>' + btn(Lo[0]) + btn(Lo[1]) +
      '<div class="lg-h">别人找我借</div>' + btn(Lo[2]) + btn(Lo[3]) +
      '<div class="lg-note">借还的钱不算收入和支出，在「账本 → 生活账本」里按人算谁欠谁</div></div>';
  }
  // 名字小按钮：还钱时列出我欠着的人，收钱时列出欠我的人，其他时候列出最近记过的人
  function whoChips() {
    var box = $('enWho'); if (!box) return;
    var sm = C.loanSummary(S.get().records), list = [], head = '常用';
    if (E.cat === 'repay') { head = '我欠'; list = sm.owe.map(function (x) { return [x.who, yuan(x.fen)]; }); }
    else if (E.cat === 'collect') { head = '欠我'; list = sm.owed.map(function (x) { return [x.who, yuan(x.fen)]; }); }
    else {
      var seen = {};
      S.get().records.slice().reverse().forEach(function (r) {
        var w = String(r.who || '').trim();
        if (!r.deleted && r.type === 'life' && w && !seen[w] && list.length < 8) { seen[w] = 1; list.push([w, '']); }
      });
    }
    list = list.filter(function (x) { return x[0] !== '没写名字'; });
    box.hidden = !list.length;
    box.innerHTML = '<span>' + head + '</span>' + list.map(function (x) {
      return '<button data-who="' + esc(x[0]) + '">' + personTag(x[0]) + (x[1] ? ' ' + x[1] : '') + '</button>';
    }).join('');
    markWho();
  }
  // 小标签：点一下选上，再点一下取消；最后一个「＋」自己加
  function subChips() {
    var box = $('enSubs'); if (!box) return;
    var key = E.dir + '|' + E.cat, l = subsOf(E.dir, E.cat);
    if (E.sub && l.indexOf(E.sub) < 0) l.unshift(E.sub);
    if (box.dataset.k === key && box.dataset.l === l.join('|')) { box.querySelectorAll('[data-sub]').forEach(mark); return; }
    box.dataset.k = key; box.dataset.l = l.join('|');
    box.innerHTML = l.map(function (x) { return '<button type="button" data-sub="' + esc(x) + '">' + esc(x) + '</button>'; }).join('') +
      '<button type="button" class="sb-add" id="enSubAdd" aria-label="改小标签">' + ic('plus', 16) + (l.length ? '' : '小标签') + '</button>';
    box.scrollLeft = 0;
    box.querySelectorAll('[data-sub]').forEach(mark);
    function mark(b) { var on = b.dataset.sub === E.sub; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }
  }
  /** 加、删小标签 */
  function subSheet(dir, cat, done) {
    var c = findCat('life', dir, cat), last = '';
    function paint() {
      var l = subsOf(dir, cat, true);
      A.openSheet('<h3 class="sub-h">' + catBubble(c, 24) + esc(c[1]) + '的小标签</h3>' +
        '<div class="sub-l">' + (l.length ? l.map(function (x) { return '<span>' + esc(x) + '<button type="button" data-sx="' + esc(x) + '" aria-label="删掉' + esc(x) + '">' + ic('x', 15) + '</button></span>'; }).join('') : '<em>还没有，在下面加一个</em>') + '</div>' +
        '<div class="sub-add"><input id="subN" maxlength="6" autocomplete="off" placeholder="最多 6 个字" aria-label="新的小标签"><button class="btn btn-soft" id="subY">加上</button></div>' +
        '<button class="btn btn-red big wide" id="subD">好了</button>');
      $('sheet').querySelector('.sub-l').onclick = function (e) {
        var b = e.target.closest('[data-sx]'); if (!b) return;
        setSubs(dir, cat, l.filter(function (x) { return x !== b.dataset.sx; }));
        if (last === b.dataset.sx) last = '';
        if (E && E.sub === b.dataset.sx) E.sub = '';
        paint(); done('');
      };
      $('subY').onclick = function () {
        var n = $('subN').value.replace(/\s+/g, '').slice(0, 6);
        if (!n) { A.toast('写几个字'); $('subN').focus(); return; }
        if (l.indexOf(n) < 0) setSubs(dir, cat, l.concat(n));
        last = n; paint(); done(n);
      };
      $('subN').onkeydown = function (e) { if (e.key === 'Enter' && !e.isComposing) $('subY').click(); };
      $('subD').onclick = function () { A.closeSheet(); };
    }
    paint();
  }
  function markWho() {
    var box = $('enWho'); if (!box) return;
    box.querySelectorAll('[data-who]').forEach(function (b) {
      var on = b.dataset.who === E.who.trim(); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on);
    });
  }

  function refreshPad() {
    var c = findCat(E.book, E.dir, E.cat), loan = E.dir === 'loan';
    if (buying()) $('enCn').innerHTML = A.cb(E.note.trim() ? A.buyIcon({ note: E.note, category: E.bcat || 'other', oneTime: kindOf() === 'once' }) : 'bag', 's', 20) + '<span>买东西</span>';
    else $('enCn').innerHTML = catBubble(c, 20) + '<span>' + esc(c[1]) + '</span>';
    var num = $('enAmt').parentNode, inDir = loan ? loanDir(E.cat) === 'in' : E.dir === 'in';
    num.classList.toggle('in', inDir); num.classList.toggle('out', !inDir);
    var shown = (E.expr || '0').replace(/-/g, '−');
    $('enAmt').textContent = '¥' + shown;
    var hasOp = /[+\-]/.test(E.expr.slice(1));
    var v = C.evalAmount(E.expr);
    $('enEq').textContent = hasOp && !isNaN(v) ? '= ' + yuan(v) : '';
    $('enDateT').textContent = dateLabel(E.date);
    $('enNote').placeholder = loan ? LOAN_ASK[E.cat] : buying() ? '买了什么（要写）' : '备注（可不填）';
    if (loan) whoChips();
    subChips();
    if (buying()) {
      var kd = kindOf();
      $('enFor').querySelectorAll('[data-kind]').forEach(function (b) { var on = b.dataset.kind === kd; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
      $('enCats').querySelectorAll('[data-bname]').forEach(function (b) { var on = onTile(b.dataset.bname); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
    }
    if ($('enTip')) $('enTip').innerHTML = inTip();
  }
  /** 记营收时在键盘上面说一句：已经点了多少、会怎么算 */
  function inTip() {
    if (E.cat === 'more') return '没点上的、卖了别的，加到这一天的营收里';
    var t = A.tapped(E.date), fen = C.evalAmount(E.expr), cur = C.dayTotal(S.get().records, E.date);
    var more = A.totalNote(fen, t);
    return more || (cur && !E.editId ? '这天登记过 ' + yuan(cur.amountFen) + '，再填就改成新的' : t.fen ? '一笔一笔记的有 ' + yuan(t.fen) + '，包在总数里' : '这一天收款记录的总数 + 现金');
  }

  // 键盘：一个数最多 8 位整数、2 位小数；可以 12+5−3 这样加减
  function press(k) {
    var e = E.expr, cur = e.split(/[+\-]/).pop();
    if (/^\d$/.test(k)) {
      if (/\.\d\d$/.test(cur)) return;
      if (cur.replace('.', '').length >= 10 || (cur.indexOf('.') < 0 && cur.length >= 8)) return;
      if (cur === '0') e = e.slice(0, -1);
      e += k;
    } else if (k === '.') {
      if (cur.indexOf('.') >= 0) return;
      e += cur === '' ? '0.' : '.';
    } else if (k === '+' || k === '-') {
      if (e === '') return;
      if (/[+\-]$/.test(e)) e = e.slice(0, -1);
      else if (/\.$/.test(e)) e = e.slice(0, -1);
      e += k;
    } else if (k === 'del') {
      e = e.slice(0, -1);
    }
    E.expr = e;
    refreshPad();
  }

  function save(again) {
    var fen = C.evalAmount(E.expr);
    if (isNaN(fen) || fen <= 0) { A.toast(E.expr ? '算出来要大于 0 才能记' : '先按数字填金额'); return; }
    if (!E.editId) lastBook = E.book;
    var note = E.note.trim();
    var c = findCat(E.book, E.dir, E.cat);
    if (E.editId) { saveEdit(fen, note, c); return; }
    var made = null, name = c[1], tail = E.date === A.today() ? '' : '（记到 ' + dateLabel(E.date) + '）';
    if (E.dir === 'loan') {
      var who = E.who.trim();
      if (!who) { A.toast(LOAN_ASK[c[0]].replace('？写名字', '？请写上名字')); $('enNote').focus(); return; }
      var d = loanDir(c[0]);
      S.add({ type: 'life', date: E.date, dir: d, cat: c[0], amountFen: fen, note: '', who: who });
      lastCat.lifeloan = c[0];
      A.toast('已记：' + loanPhrase(c[0], who) + ' ' + (d === 'in' ? '+' : '-') + yuan(fen) + tail, 3000);
      if (window.navigator.vibrate) navigator.vibrate(25);
      A.refresh();
      if (again) { E.expr = ''; E.who = ''; $('enNote').value = ''; refreshPad(); }
      else close();
      return;
    }
    if (E.book === 'life') {
      made = S.add(Object.assign({ type: 'life', date: E.date, dir: E.dir, cat: c[0], amountFen: fen, note: note }, E.sub ? { sub: E.sub } : {}));
      if (E.sub) name += '·' + E.sub;
    } else if (E.dir === 'out') {
      if (!note) { A.toast('写一下买了什么'); $('enNote').focus(); return; }
      var dup = A.dupBuy(note, fen, E.date);
      if (dup && !confirm((dup.date === E.date ? '这一天' : dateLabel(dup.date)) + '已经记过「' + note + '」' + yuan(fen) + ' 了。\n是又买了一次吗？点「确定」就再记一笔。')) return;
      var rec = made = A.addBuy({ note: note, fen: fen, date: E.date, kind: E.kind, cat: E.bcat });
      if (dup || E.kindSet) window.Tidy.see(rec.id);   // 问过了、自己点过材料还是大件的，以后不再提
      name = ''; if (rec.oneTime) tail += '（工具大件）';
    } else if (c[0] === 'total') {
      var tot = A.saveTotal(E.date, fen);
      if (note) S.update(tot.id, { note: note });
    } else {
      S.add(Object.assign({ type: 'extra', date: E.date, amountFen: fen, note: note, noTime: true }, window.Stall.tripFields(E.date)));
    }
    lastCat[E.book + E.dir] = c[0];
    var said = '已记：' + name + (note ? (name ? '·' : '') + note : '') + ' ' + (E.dir === 'in' && c[0] !== 'total' ? '+' : '') + yuan(fen) + tail;
    if (window.navigator.vibrate) navigator.vibrate(25);
    A.refresh();
    if (!made || !window.Tidy.hint(made.id, said)) A.toast(said);   // 像是记错地方了，提示条上带个按钮，点一下就挪
    if (again) { E.expr = ''; E.sub = ''; E.note = ''; E.kind = null; E.kindSet = false; E.bcat = ''; E.bname = ''; $('enNote').value = ''; refreshPad(); }
    else close();
  }

  // ---------- 改一笔 / 删一笔（从账本明细点进来） ----------
  function editText(r) {
    if (r.type === 'purchase') return A.purchaseText(r) + ' ' + yuan(r.amountFen);
    if (r.type === 'extra') return (r.total ? '一共收了 ' : '另外多收的 ') + yuan(r.amountFen);
    var c = findCat('life', r.dir === 'in' ? 'in' : 'out', r.cat);
    return (C.isLoan(r) ? loanPhrase(r.cat, r.who) : c[1] + (r.sub ? '·' + r.sub : '')) + (r.note ? '·' + r.note : '') + ' ' + yuan(r.amountFen);
  }
  function saveEdit(fen, note, c) {
    var old = E.old, patch = { amountFen: fen, date: E.date, note: note };
    if (old.type === 'extra') {
      // 「一共收了」和「另外多收的」可以互换：以前补记的营业额其实是当天总数，点一下就改过来
      patch.total = c[0] === 'total' ? true : undefined;
      if (patch.total) {
        var live = E.date === A.bizToday();
        patch.at = live ? Date.now() : undefined; patch.noTime = live ? undefined : true;
      } else if (old.total || E.date !== old.date) {
        Object.assign(patch, { noTime: true, at: undefined }, window.Stall.tripFields(E.date));
      }
    } else if (E.dir === 'loan') {
      var who = E.who.trim();
      if (!who) { A.toast('请写上是谁'); $('enNote').focus(); return; }
      Object.assign(patch, K.toLoan(c[0], who));
    } else if (E.book === 'life') {
      Object.assign(patch, K.toHome(c[0], E.dir, { sub: E.sub }));
    } else {
      if (!note) { A.toast('写一下买了什么'); $('enNote').focus(); return; }
      // 名字没改，分类就不动；改了名字、从生活账本挪来的，按名字猜
      var keep = old.type === 'purchase' ? sameName(note, old.note) || E.bcat !== old.category : E.bname && onTile(E.bname);
      Object.assign(patch, K.toStall(note, { category: keep && E.bcat || A.catOfName(note), oneTime: kindOf() === 'once' }));
      if (patch.category === old.category && !old.note && sameName(note, A.catName(old.category))) patch.note = '';
    }
    // 撤销用：把这些字段改回原来的样子（原来没有的字段就删掉）
    var back = {};
    Object.keys(patch).forEach(function (k) { back[k] = old[k]; });
    var id = E.editId;
    S.update(id, patch);
    var fixed = (E.kindSet || E.moved) && !(A.settings().seen || {})[id];
    if (fixed) window.Tidy.see(id);   // 自己定过的，查一查不再提
    var now = S.get().records.filter(function (q) { return q.id === id; })[0];
    close(); A.refresh();
    A.toast('改好了：' + editText(now), 5000, { label: '撤销', fn: function () { S.update(id, back); if (fixed) window.Tidy.see(id, true); A.refresh(); A.toast('已改回原来的'); } });
  }
  function deleteEdit() {
    var id = E.editId, r = S.get().records.filter(function (q) { return q.id === id; })[0];
    close();
    if (!r) return;
    var text = editText(r);
    S.remove(id); A.refresh();
    A.toast('已删除 ' + text, 5000, { label: '撤销', fn: function () { S.restore(id); A.refresh(); A.toast('已找回 ' + text); } });
  }
  function edit(r) { open({ edit: r }); }
  /** 改一笔的时候换账本、换支出收入借还：金额、日期、备注都带过去，换回原来那边就还是原来的 */
  function moveTo(dir) {
    var old = E.old, home = old.type === 'life', od = home ? (C.isLoan(old) ? 'loan' : old.dir === 'in' ? 'in' : 'out') : 'out', t = E.note.trim();
    E.dir = dir; E.sub = ''; E.kind = null; E.bcat = ''; E.bname = '';
    if (E.auto && t === E.auto) { t = old.note || ''; E.note = t; }
    E.auto = '';
    E.moved = (E.book === 'life') !== home || dir !== od;
    if (!E.moved) {
      if (home) { E.cat = old.cat; E.sub = old.sub || ''; } else { E.cat = ''; E.bcat = old.category; E.kind = old.oneTime ? 'once' : 'use'; }
    } else if (E.book === 'biz') {
      E.cat = ''; if (!t) E.note = E.auto = old.sub || '';   // 没写备注的，小标签就当买了什么
    } else {
      var x = K.scan([{ id: 'x', type: 'purchase', date: E.date, amountFen: 1, note: t || ' ' }], A.settings(), {})[0];
      if (!t && dir !== 'loan' && old.who) E.note = E.auto = old.who;   // 从借还挪出来：名字写进备注，别丢了
      if (dir === 'loan') { E.cat = /还|欠/.test(t) ? (old.dir === 'in' ? 'collect' : 'repay') : old.dir === 'in' ? 'borrow' : 'lend'; if (!E.who) E.who = K.whoFrom(t, K.names(S.get().records)); }
      else if (dir === 'out' && x && x.rule === 'home') E.cat = x.patch.cat;
      else E.cat = 'other';
    }
    draw();
  }

  document.addEventListener('click', function (e) {
    var box = $('entry'); if (!box || !box.contains(e.target) || !E) return;
    var b;
    if (e.target.closest('#enClose')) { close(); return; }
    if (e.target.closest('#enAddCat')) {
      A.openCatEditor(buying() ? 'buy' : E.dir, function (id) {
        if (!$('entry') || !E) return;
        if (buying()) {
          var c = A.customCats('buy').filter(function (x) { return x[0] === id; })[0];
          if (c) { E.note = E.bname = c[1]; E.bcat = c[0]; E.kind = null; }
          draw(); return;
        }
        if (id) E.cat = id;
        else if (!catsOf(E.book, E.dir).some(function (c) { return c[0] === E.cat; })) pickDefaultCat();
        draw();
      });
      return;
    }
    if ((b = e.target.closest('[data-book]'))) {
      if (b.dataset.book === E.book) return;
      // 过了零点、还算前一天的摆摊账：换到经营账本时日期跟着变，换回来再变回今天
      if (b.dataset.book === 'biz' && E.date === A.today()) E.date = A.bizToday();
      else if (b.dataset.book === 'life' && E.date === A.bizToday()) E.date = A.today();
      E.book = b.dataset.book;
      if (E.editId) { moveTo('out'); return; }
      E.dir = 'out'; E.sub = ''; pickDefaultCat(); draw(); return;
    }
    if ((b = e.target.closest('[data-dir]'))) {
      if (b.dataset.dir === E.dir) return;
      if (E.editId) { moveTo(b.dataset.dir); return; }
      E.dir = b.dataset.dir; E.sub = ''; pickDefaultCat(); draw(); return;
    }
    if ((b = e.target.closest('[data-sub]'))) { E.sub = E.sub === b.dataset.sub ? '' : b.dataset.sub; subChips(); return; }
    if (e.target.closest('#enSubAdd')) { subSheet(E.dir, E.cat, function (n) { if (!$('entry') || !E) return; if (n) E.sub = n; subChips(); }); return; }
    if ((b = e.target.closest('[data-cat]'))) {
      if (E.cat !== b.dataset.cat) E.sub = '';
      E.cat = b.dataset.cat;
      box.querySelectorAll('.en-cat, .loan-btn').forEach(function (x) {
        var on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on);
      });
      refreshPad(); return;
    }
    if ((b = e.target.closest('[data-who]'))) { E.who = b.dataset.who; $('enNote').value = E.who; markWho(); return; }
    if ((b = e.target.closest('[data-bname]'))) { E.note = E.bname = b.dataset.bname; E.bcat = b.dataset.bcat; if (!E.editId) E.kind = null; $('enNote').value = E.note; refreshPad(); return; }
    if ((b = e.target.closest('[data-kind]'))) { E.kind = b.dataset.kind; E.kindSet = true; refreshPad(); return; }
    if (e.target.closest('#enDate')) { openDatePicker(); return; }
    if ((b = e.target.closest('[data-k]'))) {
      var k = b.dataset.k;
      if (k === 'ok') save(false);
      else if (k === 'again') save(true);
      else if (k === 'delete') deleteEdit();
      else press(k);
    }
  });

  // ---------- 选日期（今天以后的日子不能选） ----------
  var pickMonth = null;
  function openDatePicker() {
    pickMonth = E.date.slice(0, 7);
    drawPicker();
  }
  function drawPicker() {
    var td = A.today(), ym = pickMonth, cells = C.monthCells(ym);
    var quick = [[td, '今天'], [addDays(td, -1), '昨天'], [addDays(td, -2), '前天']];
    var html = '<h3>记到哪一天</h3>' +
      '<div class="chips dp-quick">' + quick.map(function (q) {
        return '<button data-pick="' + q[0] + '"' + (E.date === q[0] ? ' class="on"' : '') + '>' + q[1] + '</button>';
      }).join('') + '</div>' +
      '<div class="cal-nav dp-nav"><button data-pm="-1" aria-label="上个月">' + ic('down', 20) + '</button>' +
      '<b>' + ym.slice(0, 4) + '年' + Number(ym.slice(5)) + '月</b>' +
      '<button data-pm="1"' + (ym >= td.slice(0, 7) ? ' disabled' : '') + ' aria-label="下个月">' + ic('down', 20) + '</button></div>' +
      '<div class="cal-grid dp-grid">' + WEEK.split('').map(function (w) { return '<div class="cal-wd">' + w + '</div>'; }).join('');
    for (var i = 0; i < cells.blanks; i++) html += '<div></div>';
    cells.dates.forEach(function (d) {
      var n = Number(d.slice(8));
      html += '<button class="dp-d' + (d === E.date ? ' on' : '') + (d === td ? ' today' : '') + '" data-pick="' + d + '"' +
        (d > td ? ' disabled' : '') + ' aria-label="' + dateLabel(d, true) + '">' + (d === td ? '今' : n) + '</button>';
    });
    html += '</div>';
    A.openSheet(html);
    var sh = $('sheet');
    sh.onclick = function (e) {
      var b = e.target.closest('[data-pick]');
      if (b && !b.disabled) { E.date = b.dataset.pick; A.closeSheet(); sh.onclick = null; refreshPad(); return; }
      var m = e.target.closest('[data-pm]');
      if (m && !m.disabled) { pickMonth = C.shiftMonth(pickMonth, Number(m.dataset.pm)); drawPicker(); }
    };
  }

  /**
   * 点「2026年12月」弹出来的选月份：一年 12 格，格子里写那个月的总数（经营账本也用它）
   * o = { cur: 'YYYY-MM', first: 最早有账的月份, last: 这个月, sum: function (ym) → 分, cls: 数字的颜色 }
   */
  function pickMonthSheet(o, done) {
    var y = o.cur.slice(0, 4);
    function paint() {
      var html = '<h3>看哪个月</h3><div class="cal-nav dp-nav"><button data-pm="-1" aria-label="上一年"' + (y > o.first.slice(0, 4) ? '' : ' disabled') + '>' + ic('down', 20) + '</button><b>' + y + '年</b>' +
        '<button data-pm="1" aria-label="下一年"' + (y < o.last.slice(0, 4) ? '' : ' disabled') + '>' + ic('down', 20) + '</button></div><div class="mp">';
      for (var i = 1; i <= 12; i++) {
        var ym = y + '-' + pad(i), ok = ym >= o.first && ym <= o.last, f = ok ? o.sum(ym) : 0;
        html += '<button data-ym="' + ym + '"' + (ok ? '' : ' disabled') + ' class="' + (ym === o.cur ? 'on' : '') + (ym === o.last ? ' now' : '') + '"><b>' + i + '月</b><small' + (o.cls ? ' class="' + o.cls + '"' : '') + '>' + (ok ? (f ? short(f) : '没记') : '') + '</small></button>';
      }
      A.openSheet(html + '</div>');
      var sh = $('sheet');
      sh.onclick = function (e) {
        var b = e.target.closest('[data-ym]'), p = e.target.closest('[data-pm]');
        if (b && !b.disabled) { A.closeSheet(); sh.onclick = null; done(b.dataset.ym); }
        else if (p && !p.disabled) { y = String(Number(y) + Number(p.dataset.pm)); paint(); }
      };
    }
    paint();
  }
  // 格子里的小数字：881 / 1.2万
  function short(fen) { var v = Math.round(fen / 100); return v >= 10000 ? (v / 10000).toFixed(1).replace(/\.0$/, '') + '万' : String(v); }

  // =====================================================
  //  账本页里的「生活账本」：按月 / 按年
  // =====================================================
  var L = { mode: 'month', month: null, year: null, tKind: 'out', rKind: 'out', sel: null, more: false };
  function firstLife() {
    var first = null;
    S.get().records.forEach(function (r) { if (!r.deleted && r.type === 'life' && (!first || r.date < first)) first = r.date; });
    return first || A.today();
  }
  function seg(attr, cur, items) {
    return '<div class="mini-seg' + (items.length > 2 ? ' three' : '') + '">' + items.map(function (x) {
      return '<button ' + attr + '="' + x[0] + '"' + (cur === x[0] ? ' class="on" aria-pressed="true"' : ' aria-pressed="false"') + '>' + x[1] + '</button>';
    }).join('') + '</div>';
  }
  /** ‹ 2026年12月 ›：pick 有值，中间的字就能点开选月份 */
  function navBtns(attr, label, canPrev, canNext, pick) {
    return '<div class="cal-nav"><button ' + attr + '="-1"' + (canPrev ? '' : ' disabled') + ' aria-label="往前">' + ic('down', 20) + '</button>' +
      (pick ? '<button type="button" class="nav-m" ' + pick + '="1" aria-label="选月份，现在是' + label + '">' + ic('cal', 16) + '<b>' + label + '</b></button>' : '<b>' + label + '</b>') + '<button ' + attr + '="1"' + (canNext ? '' : ' disabled') + ' aria-label="往后">' + ic('down', 20) + '</button></div>';
  }
  var BAL_TIP = '结余 = 收入 − 支出。粉红色是有剩，绿色是花超了。借款、还款这些不算收入和支出，单独在「借钱还钱」里算。摆摊赚的钱在「经营账本」里看。';

  /** 账本页的「生活账本」：红顶里是按月/按年、月份，和这个月（这一年）花了多少；下面是排行、借还、每天的明细 */
  function renderLedger(el, bookSeg, nag) {
    var td = A.today();
    if (!L.month) L.month = td.slice(0, 7);
    if (!L.year) L.year = td.slice(0, 4);
    var first = firstLife();
    var top;
    if (L.mode === 'month') {
      top = navBtns('data-lm', L.month.slice(0, 4) + '年' + Number(L.month.slice(5)) + '月', L.month > first.slice(0, 7), L.month < td.slice(0, 7), 'data-lpick');
    } else {
      top = navBtns('data-ly', L.year + '年', L.year > first.slice(0, 4), L.year < td.slice(0, 4));
    }
    var v = L.mode === 'month' ? monthView(td) : yearView(td);
    el.innerHTML = A.pageHead('账本', bookSeg, '<div class="cal-top life-top">' + seg('data-lmode', L.mode, [['month', '按月'], ['year', '按年']]) + top + '</div>' + v.head) +
      '<div class="pbody">' + (nag || '') + v.body + '</div>';
  }

  /** 收入、结余两块。结余有剩是莓红，花超了是绿 */
  function inBal(inFen, balFen) {
    return A.statsBlock([['收入', A.moneyB(inFen), 'r', 'wallet'], ['结余' + A.tip(BAL_TIP), A.moneyB(balFen), balFen < 0 ? 'g' : 'p', 'rise']]);
  }
  function monthView(td) {
    var ym = L.month, cells = C.monthCells(ym), mnum = Number(ym.slice(5));
    var R = C.summarizeLife(S.get().records, cells.from, cells.to);
    var head = A.heroBlock({ label: mnum + '月支出', fen: R.outFen, sub: '生活开销，不算摆摊进货' }) +
      inBal(R.inFen, R.balanceFen);
    if (!R.days.length) {
      return { head: head, body: loanCard() + '<div class="card empty">' + A.mascot(88) + '<p>这个月还没记生活账。<br>点下面中间的「+」记一笔。</p>' + lastMonthBtn(ym) + '</div>' };   // 月初本月是空的：借还放最前面
    }
    var html = lifeCal(R, cells, td) + rankCard(R.byCat, R.outFen, R.inFen);
    html += loanCard();
    R.days.forEach(function (d) {
      html += '<div class="card life-day" id="ld-' + d.date + '"><div class="ld-head"><span>' + dayHead(d.date) + '</span><span class="ld-sum">' +
        (d.inFen ? '<em class="up">收 ' + yuan(d.inFen) + '</em>' : '') + (d.outFen ? '<em>支 ' + yuan(d.outFen) + '</em>' : '') + '</span></div>' +
        d.items.map(function (r) {
          return lifeRow(r);
        }).join('') + '</div>';
    });
    return { head: head, body: html };
  }

  /** 这个月是空的（月初常这样）：给个按钮，直接去看上一个记过账的月份 */
  function lastMonthBtn(ym) {
    var m = S.get().records.reduce(function (t, r) { var k = r.date ? r.date.slice(0, 7) : ''; return !r.deleted && r.type === 'life' && k < ym && k > t ? k : t; }, '');
    return m ? '<button type="button" class="btn btn-ghost em-go" data-lgo="' + m + '">看' + (m.slice(0, 4) === ym.slice(0, 4) ? '' : m.slice(0, 4) + '年') + Number(m.slice(5)) + '月的账</button>' : '';
  }
  /** 一笔生活账一行，点了能改。when：写日期（按分类看的时候） */
  function lifeRow(r, when) {
    var c = findCat('life', r.dir === 'in' ? 'in' : 'out', r.cat), loan = C.isLoan(r);
    return '<div class="list-item tap" data-ledit="' + r.id + '" role="button" tabindex="0" aria-label="改这一笔">' + (when ? '<span class="lr-d">' + Number(r.date.slice(5, 7)) + '/' + Number(r.date.slice(8)) + '</span>' : catBubble(c, 20)) +
      '<div class="li-main"><span class="li-t">' + (loan ? loanHtml(r.cat, r.who) : (when && r.sub ? '' : esc(c[1])) + subTag(r.sub)) + (r.note ? '<span class="li-note">' + esc(r.note) + '</span>' : '') + '</span>' +
      (loan ? '<span class="li-s">不计收支</span>' : '') + '</div>' +
      '<span class="amt' + (loan ? ' loan' : r.dir === 'in' ? ' up' : ' out') + '">' + (r.dir === 'in' ? '+' : '-') + C.fmt(r.amountFen) + '</span>' +
      '<span class="chev">' + ic('down', 18) + '</span></div>';
  }
  /** 生活账本的日历：格子里是那天花了多少，越深花得越多；有收入的右上角一个红点。点一天跳到那天的明细，空的那天就补记 */
  function lifeCal(R, cells, td) {
    var by = {};
    R.days.forEach(function (d) { by[d.date] = d; });
    // 房租、学费这种一笔特别大的会把别的日子都衬得很浅：按从小到大排第几来分深浅
    var sorted = R.days.map(function (d) { return d.outFen; }).filter(Boolean).sort(function (a, b) { return a - b; });
    function lv(v) { return Math.max(1, Math.ceil((sorted.lastIndexOf(v) + 1) / sorted.length * 4)); }
    var html = '<div class="card life-cal"><div class="cal-grid">' + WEEK.split('').map(function (w) { return '<div class="cal-wd">' + w + '</div>'; }).join('');
    for (var i = 0; i < cells.blanks; i++) html += '<div></div>';
    cells.dates.forEach(function (date) {
      var d = by[date], n = Number(date.slice(8)), now = date === td;
      if (date > td) { html += '<div class="cal-d future"><span class="n">' + n + '</span></div>'; return; }
      html += '<button class="cal-d' + (d ? (d.outFen ? ' sp l' + lv(d.outFen) : ' flat') : ' blank') + (now ? ' today' : '') + (d && d.inFen ? ' got' : '') + '" data-lday="' + date + '" aria-label="' + n + '日' +
        (d ? (d.outFen ? '花了 ' + yuan(d.outFen) : '') + (d.inFen ? '收入 ' + yuan(d.inFen) : '') || '有借还' : '没有记账，点了补记') + '"><span class="n">' + (now ? '今' : n) + '</span>' +
        (d ? '<span class="v">' + (d.outFen ? short(d.outFen) : d.inFen ? '+' + short(d.inFen) : '借还') + '</span>' : '') + '</button>';
    });
    return html + '</div><div class="cal-key" aria-hidden="true"><span>花得少</span><i class="sp l1"></i><i class="sp l2"></i><i class="sp l3"></i><i class="sp l4"></i><span>多</span><i class="got-k"></i><span>有收入</span></div></div>';
  }
  /** 点「钱花在哪了」里的一类：小标签怎么分的 + 每一笔 */
  function openCat(kind, cat) {
    var c = findCat('life', kind, cat), cells = L.mode === 'month' ? C.monthCells(L.month) : { from: L.year + '-01-01', to: L.year + '-12-31' };
    var list = S.get().records.filter(function (r) { return !r.deleted && r.type === 'life' && !C.isLoan(r) && (r.dir === 'in' ? 'in' : 'out') === kind && r.cat === cat && r.date >= cells.from && r.date <= cells.to; })
      .sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : (b.ts || 0) - (a.ts || 0); }), sum = 0, by = {};
    if (!list.length) { A.closeSheet(); return; }
    list.forEach(function (r) { sum += r.amountFen; var k = r.sub || ''; by[k] = (by[k] || 0) + r.amountFen; });
    var ks = Object.keys(by).sort(function (a, b) { return !a ? 1 : !b ? -1 : by[b] - by[a]; }), max = Math.max.apply(null, ks.map(function (k) { return by[k]; }));
    A.openSheet('<h3 class="sub-h">' + catBubble(c, 24) + esc(c[1]) + '</h3><div class="day-hero"><span>' + (L.mode === 'month' ? Number(L.month.slice(5)) + '月' : L.year + '年') + ' · ' + list.length + ' 笔</span><b' + (kind === 'in' ? ' class="up"' : '') + '>' + yuan(sum) + '</b></div>' +
      (ks.length > 1 || ks[0] ? '<div class="sub-b">' + ks.map(function (k) {
        return '<div class="rank-row"><span class="rk-n">' + (k ? esc(k) : '没分的') + '</span><span class="rk-bar"><i class="t-' + (k ? c[3] : 's') + '" style="width:' + Math.max(4, Math.round(by[k] * 100 / max)) + '%"></i></span><span class="rk-v">' + yuan(by[k]) + '</span></div>';
      }).join('') + '</div>' : '') +
      '<div class="sale-list">' + list.slice(0, 200).map(function (r) { return lifeRow(r, true); }).join('') + '</div><button class="btn btn-ghost big wide" id="ocX">关闭</button>');
    $('ocX').onclick = A.closeSheet;
    $('sheet').querySelector('.sale-list').onclick = function (e) {
      var b = e.target.closest('[data-ledit]'), r = b && S.get().records.filter(function (q) { return q.id === b.dataset.ledit; })[0];
      if (r) { A.closeSheet(); edit(r); }
    };
  }

  function yearView(td) {
    var y = L.year, Y = C.summarizeLifeYear(S.get().records, y, td);
    var isThis = y === td.slice(0, 4);
    var avgRule = Y.monthsCounted ? '平均每月 = 全年加起来 ÷ ' + Y.monthsCounted + ' 个月（从这一年第一次记账的月份算到' + (isThis ? '这个月' : '12 月') + '）。' : '';
    var head = A.heroBlock({ label: y + '年支出', fen: Y.outFen, sub: Y.monthsCounted ? '平均每月 ' + yuan(Y.avgOutFen) : '这一年还没记生活账' }) +
      inBal(Y.inFen, Y.balanceFen);
    if (!Y.monthsCounted) return { head: head, body: '<div class="card empty">' + A.mascot(88) + '<p>' + y + '年还没有生活账。</p></div>' + loanCard() };
    var html = '<div class="card"><div class="kv">' +
      '<div class="c-r"><span>月均收入</span><b>' + yuan(Y.avgInFen) + '</b></div>' +
      '<div class="c-' + (Y.avgBalanceFen >= 0 ? 'p' : 'g') + '"><span>月均结余' + (avgRule ? A.tip(avgRule) : '') + '</span><b class="' + (Y.avgBalanceFen >= 0 ? 'up' : 'down') + '">' + yuan(Y.avgBalanceFen) + '</b></div>' +
      '</div></div>';

    // 每月趋势
    var vals = Y.months.map(function (m) { return L.tKind === 'out' ? m.outFen : L.tKind === 'in' ? m.inFen : m.inFen - m.outFen; });
    var defSel = isThis ? Number(td.slice(5, 7)) - 1 : 11;
    var sel = L.sel == null ? defSel : L.sel;
    var kname = { out: '支出', in: '收入', bal: '结余' }[L.tKind];
    html += '<div class="card"><div class="cal-top">' + A.cardTitle('chart', 'o', '每月趋势') +
      seg('data-lt', L.tKind, [['out', '支出'], ['in', '收入'], ['bal', '结余']]) + '</div>' +
      monthBars(vals, { sel: sel, kind: L.tKind, attr: 'data-lbm' }) +
      '<div class="bm-cap"><span>' + (sel + 1) + '月' + kname + ' <b class="' + (L.tKind === 'bal' ? (vals[sel] >= 0 ? 'up' : 'down') : L.tKind === 'in' ? 'up' : '') + '">' + yuan(vals[sel]) + '</b></span>' +
      '<button class="link-btn" data-lgo="' + y + '-' + pad(sel + 1) + '">看这个月明细 ›</button></div></div>';
    html += rankCard(Y.byCat, Y.outFen, Y.inFen);
    html += loanCard();
    return { head: head, body: html };
  }

  /** 12 个月的柱状图（经营账本也用它）。kind：out 支出（琥珀）/ in 收入（红）/ bal 有剩莓红、花超绿。选中的那个月深，别的浅 */
  function monthBars(vals, o) {
    var W = 340, H = 168, T = 16, B = 138, ph = B - T;
    var top = Math.max(0, Math.max.apply(null, vals)), bot = Math.min(0, Math.min.apply(null, vals));
    if (top === 0 && bot === 0) top = 1;
    function yv(v) { return T + (top - v) / (top - bot) * ph; }
    var slot = W / 12, bw = Math.min(18, slot * 0.62), zero = yv(0);
    var svg = '<svg class="mbars" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="每月柱状图">';
    svg += '<line x1="0" x2="' + W + '" y1="' + zero + '" y2="' + zero + '" stroke="#f0dccb" stroke-width="1"/>';
    vals.forEach(function (v, i) {
      var x = i * slot + (slot - bw) / 2, y1 = yv(Math.max(v, 0)), y2 = yv(Math.min(v, 0));
      var hgt = Math.max(v ? 2 : 0, y2 - y1);
      var on = i === o.sel, two = o.kind === 'out' ? ['#ee8a0c', '#fcd190'] : o.kind === 'in' ? ['#d6362b', '#f9b9ab'] : v >= 0 ? ['#dd4f8e', '#f7bdd5'] : ['#4fa13a', '#bfe0b2'], col = two[on ? 0 : 1];
      if (v) svg += '<rect x="' + x.toFixed(1) + '" y="' + (v >= 0 ? zero - hgt : zero).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + hgt.toFixed(1) +
        '" rx="5" fill="' + col + '"/>';
      svg += '<text x="' + (i * slot + slot / 2).toFixed(1) + '" y="' + (H - 8) + '" text-anchor="middle" font-size="12" fill="' + (on ? '#2b1d16' : '#8c7b70') + '"' + (on ? ' font-weight="700"' : '') + '>' + (i + 1) + '</text>';
      svg += '<rect class="bm-hit" ' + o.attr + '="' + i + '" x="' + (i * slot).toFixed(1) + '" y="0" width="' + slot.toFixed(1) + '" height="' + H + '" fill="transparent"><title>' + (i + 1) + '月</title></rect>';
    });
    return svg + '</svg>';
  }

  function rankCard(byCat, outFen, inFen) {
    var k = L.rKind, list = byCat[k], total = k === 'out' ? outFen : inFen;
    var html = '<div class="card"><div class="cal-top">' + A.cardTitle('wallet', k === 'out' ? 'a' : 'r', k === 'out' ? '钱花在哪了' : '钱从哪来') +
      seg('data-lr', k, [['out', '支出'], ['in', '收入']]) + '</div>';
    if (!list.length) return html + '<div class="empty" style="padding:14px 0">' + (k === 'out' ? '这段时间没有支出' : '这段时间没有收入') + '</div></div>';
    var max = list[0][1] || 1, c0 = findCat('life', k, list[0][0]);
    // 两样以上画圆环（最大的写在中间），只有一样就一句话
    html += list.length > 1 && total ? A.donut(list.map(function (x) { return [findCat('life', k, x[0])[1], x[1] / total]; }))
      : '<div class="rk-h">' + (k === 'out' ? '都花在' : '都来自') + esc(c0[1]) + '：<b class="hl">' + yuan(list[0][1]) + '</b></div>';
    var all = L.more || list.length <= 7, shown = all ? list : list.slice(0, 5);
    return html + shown.map(function (x, i) {
      var c = findCat('life', k, x[0]), pct = total ? Math.round(x[1] * 100 / total) : 0;
      return '<div class="rank-row tap" data-lcat="' + k + '|' + esc(x[0]) + '" role="button" tabindex="0" aria-label="看' + esc(c[1]) + '的每一笔">' + catBubble(c, 18) +
        '<span class="rk-n">' + esc(c[1]) + '</span>' +
        '<span class="rk-bar"><i style="background:' + A.pieColor(i) + ';width:' + Math.max(4, Math.round(x[1] * 100 / max)) + '%"></i></span>' +
        '<span class="rk-v ' + (k === 'out' ? 'out' : 'up') + '">' + yuan(x[1]) + '<small>' + pct + '%</small></span></div>';
    }).join('') + (all ? '' : '<button type="button" class="link-btn rk-more" data-lmore="1">还有 ' + (list.length - 5) + ' 类' + ic('down', 16) + '</button>') + '</div>';
  }

  function loanCard() {
    var s = C.loanSummary(S.get().records);
    if (!s.any) return '';
    // 一个人一块：名字标签、还差多少，下面一条槽填的是已经还了多少，再下面是最近几笔：哪天、多少钱
    function recent(who, side) {
      var l = C.loanBook(S.get().records, who).list.filter(function (x) { return x.side === side; }).reverse(), n = l.length > 4 ? 3 : 4;
      return '<div class="lp-l">' + l.slice(0, n).map(function (x) { return loanRow(x); }).join('') +
        (l.length > n ? '<button type="button" class="lp-more" data-lwho="' + esc(who) + '">看全部 ' + l.length + ' 笔</button>' : '') + '</div>';
    }
    function part(list, mine) {
      if (!list.length) return '';
      return '<div class="loan-h c-' + (mine ? 'g' : 'r') + '">' + ic(mine ? 'coinOut' : 'coinIn', 20, 2.1) + '<b>' + (mine ? '我欠的' : '欠我的') + '</b><span>' + list.length + ' 人 · ' + yuan(mine ? s.oweFen : s.owedFen) + '</span></div>' + list.map(function (x) {
        var p = s.people[x.who], all = mine ? p.borrow : p.lend, back = mine ? p.repay : p.collect;
        return '<div class="loan-p ' + (mine ? 'owe' : 'owed') + '"><button type="button" class="lp-t" data-lwho="' + esc(x.who) + '" aria-label="看' + esc(x.who) + '的每一笔">' + personTag(x.who) + '<b>' + yuan(x.fen) + '</b><span class="chev">' + ic('down', 18) + '</span></button>' +
          '<div class="lp-bar"><i style="width:' + (back ? Math.max(3, Math.round(back * 100 / all)) : 0) + '%"></i></div>' +
          '<div class="lp-s"><span>' + (back ? '还了 ' + yuan(back) : '还没还过') + '</span><span>一共借了 ' + yuan(all) + '</span></div>' + recent(x.who, mine ? 'in' : 'out') + '</div>';
      }).join('');
    }
    var done = Object.keys(s.people).filter(function (w) { return !s.people[w].oweFen && !s.people[w].owedFen; });
    return '<div class="card loan-card">' + A.cardTitle('wallet', 'g', '借钱还钱', '按人分开算，所有日子加在一起：我欠某人 = 借他的 − 还他的；某人欠我 = 借给他的 − 他还我的。只按账本里记过的算，以前借的没记过的话，这里会算少。这些钱不算进收入、支出和结余。') +
      part(s.owed, false) + part(s.owe, true) +
      (done.length ? '<div class="loan-done"><em>两清</em>' + done.map(function (w) { return '<button type="button" class="ld-w" data-lwho="' + esc(w) + '" aria-label="看' + esc(w) + '的每一笔">' + personTag(w) + '</button>'; }).join('') + '</div>' : '') + '</div>';
  }
  /** 借还的一笔：哪天、借还是还、多少。full：带星期和「记完还差多少」 */
  function loanRow(x, full) {
    var r = x.r, p = r.date.split('-'), y = p[0] === A.today().slice(0, 4) || (!full && r.date >= addDays(A.today(), -300)) ? '' : p[0] + '年';
    return '<div class="lr tap" data-ledit="' + r.id + '" role="button" tabindex="0" aria-label="改这一笔"><i class="' + (x.up ? 'up' : 'back') + '">' + (x.up ? '借' : '还') + '</i>' +
      '<span class="lr-m"><span class="lr-t"><b>' + y + Number(p[1]) + '月' + Number(p[2]) + '日</b>' + (full ? '<u>周' + WEEK.charAt(new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2])).getDay()) + '</u>' : '') + (r.note ? '<em>' + esc(r.note) + '</em>' : '') + '</span>' +
      (full ? '<small>' + (x.leftFen ? '记完还差 ' + yuan(x.leftFen) : '还清了') + '</small>' : '') + '</span>' +
      '<span class="lr-v">' + (x.up ? '' : '-') + yuan(r.amountFen) + '</span></div>';
  }
  /** 点人名：跟这个人的每一笔，新的在上面 */
  function openLoan(who) {
    var B = C.loanBook(S.get().records, who), name = who === '没写名字' ? '' : who;
    if (!B.list.length) { A.closeSheet(); return; }
    var html = '<h3 class="sub-h">' + personTag(who) + '</h3>', acts = '';
    ['out', 'in'].forEach(function (k) {
      var s = B[k], l = B.list.filter(function (x) { return x.side === k; }).reverse();
      if (!l.length) return;
      html += '<div class="loan-p ' + (k === 'out' ? 'owed' : 'owe') + '"><div class="lp-t"><span>' + (k === 'out' ? (s.leftFen ? '还欠我' : '都还清了') : s.leftFen ? '我还欠' : '我都还清了') + '</span><b>' + yuan(s.leftFen) + '</b></div>' +
        '<div class="lp-bar"><i style="width:' + (s.downFen ? Math.min(100, Math.max(3, Math.round(s.downFen * 100 / (s.upFen || s.downFen)))) : 0) + '%"></i></div>' +
        '<div class="lp-s"><span>' + (s.downN ? '还了 ' + s.downN + ' 笔 ' + yuan(s.downFen) : '还没还过') + '</span><span>借了 ' + s.upN + ' 笔 ' + yuan(s.upFen) + '</span></div></div>' +
        '<div class="lr-all">' + l.map(function (x) { return loanRow(x, true); }).join('') + '</div>';
      if (s.leftFen && name) acts += '<button class="btn btn-red big" data-lpay="' + (k === 'out' ? 'collect' : 'repay') + '">' + (k === 'out' ? 'TA 还钱了' : '我还钱了') + '</button>';
    });
    A.openSheet('<div class="lr-box">' + html + '</div><div class="lr-act"><button class="btn btn-ghost big" id="olX">关闭</button>' + acts + '</div>');
    $('olX').onclick = A.closeSheet;
    $('sheet').querySelectorAll('[data-lpay]').forEach(function (b) { b.onclick = function () { A.closeSheet(); open({ book: 'life', dir: 'loan', cat: b.dataset.lpay, who: name }); }; });
    $('sheet').querySelector('.lr-box').onclick = function (e) {
      var b = e.target.closest('[data-ledit]'), r = b && S.get().records.filter(function (q) { return q.id === b.dataset.ledit; })[0];
      if (r) { A.closeSheet(); edit(r); }
    };
  }

  document.getElementById('page-ledger').addEventListener('click', function (e) {
    if (window.Ledger.book() !== 'life') return;
    var b;
    if ((b = e.target.closest('[data-lmode]'))) { L.mode = b.dataset.lmode; L.sel = null; window.Ledger.render(); return; }
    if (e.target.closest('[data-lpick]')) {
      pickMonthSheet({ cur: L.month, first: firstLife().slice(0, 7), last: A.today().slice(0, 7), sum: function (ym) { var c = C.monthCells(ym); return C.summarizeLife(S.get().records, c.from, c.to).outFen; } },
        function (ym) { L.month = ym; window.Ledger.render(); window.scrollTo(0, 0); });
      return;
    }
    if ((b = e.target.closest('[data-lday]'))) {
      var card = $('ld-' + b.dataset.lday);
      if (card) { window.scrollTo({ top: card.getBoundingClientRect().top + window.pageYOffset - 12, behavior: 'smooth' }); card.classList.remove('flash'); void card.offsetWidth; card.classList.add('flash'); }
      else open({ book: 'life', date: b.dataset.lday });
      return;
    }
    if ((b = e.target.closest('[data-lcat]'))) { var kc = b.dataset.lcat.split('|'); openCat(kc[0], kc[1]); return; }
    if ((b = e.target.closest('[data-lwho]'))) { openLoan(b.dataset.lwho); return; }
    if (e.target.closest('[data-lmore]')) { L.more = true; window.Ledger.render(); return; }
    if ((b = e.target.closest('[data-lm]')) && !b.disabled) { L.month = C.shiftMonth(L.month, Number(b.dataset.lm)); window.Ledger.render(); return; }
    if ((b = e.target.closest('[data-ly]')) && !b.disabled) { L.year = String(Number(L.year) + Number(b.dataset.ly)); L.sel = null; window.Ledger.render(); return; }
    if ((b = e.target.closest('[data-lt]'))) { L.tKind = b.dataset.lt; window.Ledger.render(); return; }
    if ((b = e.target.closest('[data-lr]'))) { L.rKind = b.dataset.lr; window.Ledger.render(); return; }
    if ((b = e.target.closest('[data-lbm]'))) { L.sel = Number(b.getAttribute('data-lbm')); window.Ledger.render(); return; }
    if ((b = e.target.closest('[data-lgo]'))) { L.mode = 'month'; L.month = b.dataset.lgo; window.Ledger.render(); window.scrollTo(0, 0); return; }
    var ed = e.target.closest('[data-ledit]');
    if (ed) { var rr = S.get().records.filter(function (q) { return q.id === ed.dataset.ledit && !q.deleted; })[0]; if (rr) edit(rr); }
  });

  window.Life = { pickMonth: pickMonthSheet, subsOf: subsOf, setSubs: setSubs, subTag: subTag, SUBS: SUBS, loanPhrase: loanPhrase, LOAN_ASK: LOAN_ASK, personTag: personTag, loanHtml: loanHtml, open: open, close: close, edit: edit, renderLedger: renderLedger, monthBars: monthBars, LIFE: LIFE,
    cats: function (dir) { return catsOf('life', dir); }, findCat: findCat };
})();
