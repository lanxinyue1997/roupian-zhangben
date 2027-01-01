/*
 * life.js —— 中间的「+」：记一笔（生活账 / 经营账都在这里记），以及账本页里的「生活账本」
 *
 * 生活账的记录长这样：{ type: 'life', date, dir: 'out'|'in', cat, amountFen, note, who（借还才有：跟谁） }
 * 它不会算进摆摊的利润（calc.js 的 summarizeRange 会跳过它）。
 * 经营账从这里记，和首页的快捷按钮记的是同一种记录：买东西 → purchase（只写买了什么、多少钱），营收 → extra（一共收了 / 另外多收的）。
 */
(function () {
  'use strict';
  var C = window.Calc, S = window.Store, A = window.App;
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
    E = { book: opt.book || lastBook || (S.get().records.some(function (r) { return !r.deleted && r.type === 'life'; }) ? 'life' : 'biz'), dir: 'out', cat: null, expr: '', date: A.today(), note: '', who: '', kind: null, bcat: '' };
    if (E.book === 'biz') E.date = A.bizToday();
    pickDefaultCat();
    var r = opt.edit;
    if (r) {
      // 改一笔：把原来的金额、分类、日期、备注都填好；记的是哪种账不能换（要换就删了重记）
      E.editId = r.id; E.expr = C.fmt(r.amountFen); E.date = r.date; E.note = r.note || '';
      if (r.type === 'life') { E.book = 'life'; E.dir = C.isLoan(r) ? 'loan' : (r.dir === 'in' ? 'in' : 'out'); E.cat = r.cat; E.who = r.who || ''; }
      else if (r.type === 'purchase') { E.book = 'biz'; E.dir = 'out'; E.bcat = r.category; E.kind = r.oneTime ? 'once' : 'use'; if (!E.note) E.note = A.catName(r.category); }
      else if (r.type === 'extra') { E.book = 'biz'; E.dir = 'in'; E.cat = r.total ? 'total' : 'more'; }
      E.old = JSON.parse(JSON.stringify(r));
    }
    var box = document.createElement('div');
    box.className = 'entry'; box.id = 'entry';
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', '记一笔');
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
        (E.editId ? '<div class="en-title">改一笔<small>' + (E.book === 'biz' ? '经营账本' : '生活账本') + '</small></div>' :
        '<div class="en-book" role="tablist" aria-label="记到哪个账本">' +
          '<button data-book="life" role="tab" aria-selected="' + (E.book === 'life') + '"' + (E.book === 'life' ? ' class="on"' : '') + '>生活账本</button>' +
          '<button data-book="biz" role="tab" aria-selected="' + (E.book === 'biz') + '"' + (E.book === 'biz' ? ' class="on"' : '') + '>经营账本</button>' +
        '</div>') +
      '</div>' +
      // 改一笔时：生活账的支出和收入可以互换（记反了），借还和经营账不换
      (E.editId && (E.book === 'biz' || E.dir === 'loan') ? '' :
      '<div class="en-dir" role="tablist" aria-label="支出还是收入">' +
        '<button data-dir="out" role="tab" aria-selected="' + (E.dir === 'out') + '"' + (E.dir === 'out' ? ' class="on"' : '') + '>' + (E.book === 'biz' ? '买东西' : '支出') + '</button>' +
        '<button data-dir="in" role="tab" aria-selected="' + (E.dir === 'in') + '"' + (E.dir === 'in' ? ' class="on"' : '') + '>' + (E.book === 'biz' ? '营收' : '收入') + '</button>' +
        (E.book === 'life' && !E.editId ? '<button data-dir="loan" role="tab" aria-selected="' + (E.dir === 'loan') + '"' + (E.dir === 'loan' ? ' class="on"' : '') + '>借还</button>' : '') +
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
    var name = c[1], tail = E.date === A.today() ? '' : '（记到 ' + dateLabel(E.date) + '）';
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
      S.add({ type: 'life', date: E.date, dir: E.dir, cat: c[0], amountFen: fen, note: note });
    } else if (E.dir === 'out') {
      if (!note) { A.toast('写一下买了什么'); $('enNote').focus(); return; }
      var dup = A.dupBuy(note, fen, E.date);
      if (dup && !confirm((dup.date === E.date ? '这一天' : dateLabel(dup.date)) + '已经记过「' + note + '」' + yuan(fen) + ' 了。\n是又买了一次吗？点「确定」就再记一笔。')) return;
      var rec = A.addBuy({ note: note, fen: fen, date: E.date, kind: E.kind, cat: E.bcat });
      name = ''; if (rec.oneTime) tail += '（工具大件）';
    } else if (c[0] === 'total') {
      var tot = A.saveTotal(E.date, fen);
      if (note) S.update(tot.id, { note: note });
    } else {
      S.add(Object.assign({ type: 'extra', date: E.date, amountFen: fen, note: note, noTime: true }, window.Stall.tripFields(E.date)));
    }
    lastCat[E.book + E.dir] = c[0];
    A.toast('已记：' + name + (note ? (name ? '·' : '') + note : '') + ' ' + (E.dir === 'in' && c[0] !== 'total' ? '+' : '') + yuan(fen) + tail);
    if (window.navigator.vibrate) navigator.vibrate(25);
    A.refresh();
    if (again) { E.expr = ''; E.note = ''; E.kind = null; E.bcat = ''; E.bname = ''; $('enNote').value = ''; refreshPad(); }
    else close();
  }

  // ---------- 改一笔 / 删一笔（从账本明细点进来） ----------
  function editText(r) {
    if (r.type === 'purchase') return A.purchaseText(r) + ' ' + yuan(r.amountFen);
    if (r.type === 'extra') return (r.total ? '一共收了 ' : '另外多收的 ') + yuan(r.amountFen);
    var c = findCat('life', r.dir === 'in' ? 'in' : 'out', r.cat);
    return (C.isLoan(r) ? loanPhrase(r.cat, r.who) : c[1]) + (r.note ? '·' + r.note : '') + ' ' + yuan(r.amountFen);
  }
  function saveEdit(fen, note, c) {
    var old = E.old, patch = { amountFen: fen, date: E.date, note: note };
    if (old.type === 'life') {
      if (E.dir === 'loan') {
        var who = E.who.trim();
        if (!who) { A.toast('请写上是谁'); $('enNote').focus(); return; }
        patch.who = who; patch.note = ''; patch.dir = loanDir(c[0]);
      } else patch.dir = E.dir;
      patch.cat = c[0];
    } else if (old.type === 'purchase') {
      if (!note) { A.toast('写一下买了什么'); $('enNote').focus(); return; }
      patch.oneTime = kindOf() === 'once';
      // 名字没改，分类就不动；改了名字按新名字猜
      patch.category = sameName(note, old.note) || E.bcat !== old.category ? E.bcat || A.catOfName(note) : A.catOfName(note);
      if (patch.category === old.category && !old.note && sameName(note, A.catName(old.category))) patch.note = '';
    } else if (old.type === 'extra') {
      // 「一共收了」和「另外多收的」可以互换：以前补记的营业额其实是当天总数，点一下就改过来
      patch.total = c[0] === 'total' ? true : undefined;
      if (patch.total) {
        var live = E.date === A.bizToday();
        patch.at = live ? Date.now() : undefined; patch.noTime = live ? undefined : true;
      } else if (old.total || E.date !== old.date) {
        Object.assign(patch, { noTime: true, at: undefined }, window.Stall.tripFields(E.date));
      }
    }
    // 撤销用：把这些字段改回原来的样子（原来没有的字段就删掉）
    var back = {};
    Object.keys(patch).forEach(function (k) { back[k] = old[k]; });
    var id = E.editId;
    S.update(id, patch);
    var now = S.get().records.filter(function (q) { return q.id === id; })[0];
    close(); A.refresh();
    A.toast('改好了：' + editText(now), 5000, { label: '撤销', fn: function () { S.update(id, back); A.refresh(); A.toast('已改回原来的'); } });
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
      E.book = b.dataset.book; E.dir = 'out'; pickDefaultCat(); draw(); return;
    }
    if ((b = e.target.closest('[data-dir]'))) {
      if (b.dataset.dir === E.dir) return;
      E.dir = b.dataset.dir; pickDefaultCat(); draw(); return;
    }
    if ((b = e.target.closest('[data-cat]'))) {
      E.cat = b.dataset.cat;
      box.querySelectorAll('.en-cat, .loan-btn').forEach(function (x) {
        var on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on);
      });
      refreshPad(); return;
    }
    if ((b = e.target.closest('[data-who]'))) { E.who = b.dataset.who; $('enNote').value = E.who; markWho(); return; }
    if ((b = e.target.closest('[data-bname]'))) { E.note = E.bname = b.dataset.bname; E.bcat = b.dataset.bcat; if (!E.editId) E.kind = null; $('enNote').value = E.note; refreshPad(); return; }
    if ((b = e.target.closest('[data-kind]'))) { E.kind = b.dataset.kind; refreshPad(); return; }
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

  // =====================================================
  //  账本页里的「生活账本」：按月 / 按年
  // =====================================================
  var L = { mode: 'month', month: null, year: null, tKind: 'out', rKind: 'out', sel: null };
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
  function navBtns(attr, label, canPrev, canNext) {
    return '<div class="cal-nav"><button ' + attr + '="-1"' + (canPrev ? '' : ' disabled') + ' aria-label="往前">' + ic('down', 20) + '</button>' +
      '<b>' + label + '</b><button ' + attr + '="1"' + (canNext ? '' : ' disabled') + ' aria-label="往后">' + ic('down', 20) + '</button></div>';
  }
  var BAL_TIP = '结余 = 收入 − 支出。红色是有剩，绿色是花超了。借款、还款这些不算收入和支出，单独在「借钱还钱」里算。摆摊赚的钱在「经营账本」里看。';

  /** 账本页的「生活账本」：红顶里是按月/按年、月份，和这个月（这一年）花了多少；下面是排行、借还、每天的明细 */
  function renderLedger(el, bookSeg, nag) {
    var td = A.today();
    if (!L.month) L.month = td.slice(0, 7);
    if (!L.year) L.year = td.slice(0, 4);
    var first = firstLife();
    var top;
    if (L.mode === 'month') {
      top = navBtns('data-lm', L.month.slice(0, 4) + '年' + Number(L.month.slice(5)) + '月', L.month > first.slice(0, 7), L.month < td.slice(0, 7));
    } else {
      top = navBtns('data-ly', L.year + '年', L.year > first.slice(0, 4), L.year < td.slice(0, 4));
    }
    var v = L.mode === 'month' ? monthView(td) : yearView(td);
    el.innerHTML = A.pageHead('账本', bookSeg, '<div class="cal-top life-top">' + seg('data-lmode', L.mode, [['month', '按月'], ['year', '按年']]) + top + '</div>' + v.head) +
      '<div class="pbody">' + (nag || '') + v.body + '</div>';
  }

  function monthView(td) {
    var ym = L.month, cells = C.monthCells(ym), mnum = Number(ym.slice(5));
    var R = C.summarizeLife(S.get().records, cells.from, cells.to);
    var head = A.heroBlock({ label: mnum + '月支出', fen: R.outFen, sub: '生活开销，不算摆摊进货' }) +
      A.statsBlock([['收入', A.moneyB(R.inFen)], ['结余' + A.tip(BAL_TIP), A.moneyB(R.balanceFen)]]);
    if (!R.days.length) {
      return { head: head, body: '<div class="card empty">' + A.mascot(88) + '<p>这个月还没记生活账。<br>点下面中间的「+」记一笔。</p></div>' + loanCard() };
    }
    var html = rankCard(R.byCat, R.outFen, R.inFen);
    html += loanCard();
    R.days.forEach(function (d) {
      html += '<div class="card life-day"><div class="ld-head"><span>' + dayHead(d.date) + '</span><span class="ld-sum">' +
        (d.inFen ? '<em class="up">收 ' + yuan(d.inFen) + '</em>' : '') + (d.outFen ? '<em>支 ' + yuan(d.outFen) + '</em>' : '') + '</span></div>' +
        d.items.map(function (r) {
          var c = findCat('life', r.dir === 'in' ? 'in' : 'out', r.cat), loan = C.isLoan(r);
          return '<div class="list-item tap" data-ledit="' + r.id + '" role="button" tabindex="0" aria-label="改这一笔">' + catBubble(c, 20) +
            '<div class="li-main"><span class="li-t">' + (loan ? loanHtml(r.cat, r.who) : esc(c[1])) + (r.note ? '<span class="li-note">' + esc(r.note) + '</span>' : '') + '</span>' +
            (loan ? '<span class="li-s">不计收支</span>' : '') + '</div>' +
            '<span class="amt' + (loan ? ' loan' : r.dir === 'in' ? ' up' : '') + '">' + (r.dir === 'in' ? '+' : '-') + C.fmt(r.amountFen) + '</span>' +
            '<span class="chev">' + ic('down', 18) + '</span></div>';
        }).join('') + '</div>';
    });
    return { head: head, body: html };
  }

  function yearView(td) {
    var y = L.year, Y = C.summarizeLifeYear(S.get().records, y, td);
    var isThis = y === td.slice(0, 4);
    var avgRule = Y.monthsCounted ? '平均每月 = 全年加起来 ÷ ' + Y.monthsCounted + ' 个月（从这一年第一次记账的月份算到' + (isThis ? '这个月' : '12 月') + '）。' : '';
    var head = A.heroBlock({ label: y + '年支出', fen: Y.outFen, sub: Y.monthsCounted ? '平均每月 ' + yuan(Y.avgOutFen) : '这一年还没记生活账' }) +
      A.statsBlock([['收入', A.moneyB(Y.inFen)], ['结余' + A.tip(BAL_TIP), A.moneyB(Y.balanceFen)]]);
    if (!Y.monthsCounted) return { head: head, body: '<div class="card empty">' + A.mascot(88) + '<p>' + y + '年还没有生活账。</p></div>' + loanCard() };
    var html = '<div class="card"><div class="kv">' +
      '<div><span>月均收入</span><b>' + yuan(Y.avgInFen) + '</b></div>' +
      '<div><span>月均结余' + (avgRule ? A.tip(avgRule) : '') + '</span><b class="' + (Y.avgBalanceFen >= 0 ? 'up' : 'down') + '">' + yuan(Y.avgBalanceFen) + '</b></div>' +
      '</div></div>';

    // 每月趋势
    var vals = Y.months.map(function (m) { return L.tKind === 'out' ? m.outFen : L.tKind === 'in' ? m.inFen : m.inFen - m.outFen; });
    var defSel = isThis ? Number(td.slice(5, 7)) - 1 : 11;
    var sel = L.sel == null ? defSel : L.sel;
    var kname = { out: '支出', in: '收入', bal: '结余' }[L.tKind];
    html += '<div class="card"><div class="cal-top"><div class="card-title" style="margin:0">每月趋势</div>' +
      seg('data-lt', L.tKind, [['out', '支出'], ['in', '收入'], ['bal', '结余']]) + '</div>' +
      monthBars(vals, { sel: sel, kind: L.tKind, attr: 'data-lbm' }) +
      '<div class="bm-cap"><span>' + (sel + 1) + '月' + kname + ' <b class="' + (L.tKind === 'bal' ? (vals[sel] >= 0 ? 'up' : 'down') : L.tKind === 'in' ? 'up' : '') + '">' + yuan(vals[sel]) + '</b></span>' +
      '<button class="link-btn" data-lgo="' + y + '-' + pad(sel + 1) + '">看这个月明细 ›</button></div></div>';
    html += rankCard(Y.byCat, Y.outFen, Y.inFen);
    html += loanCard();
    return { head: head, body: html };
  }

  /** 12 个月的柱状图（经营账本也用它）。kind：out 支出（棕色）/ in 收入（红）/ bal 正红负绿 */
  function monthBars(vals, o) {
    var W = 340, H = 168, T = 16, B = 138, ph = B - T;
    var top = Math.max(0, Math.max.apply(null, vals)), bot = Math.min(0, Math.min.apply(null, vals));
    if (top === 0 && bot === 0) top = 1;
    function yv(v) { return T + (top - v) / (top - bot) * ph; }
    var slot = W / 12, bw = Math.min(18, slot * 0.62), zero = yv(0);
    var svg = '<svg class="mbars" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="每月柱状图">';
    svg += '<line x1="0" x2="' + W + '" y1="' + zero + '" y2="' + zero + '" stroke="#e4d8ca" stroke-width="1"/>';
    vals.forEach(function (v, i) {
      var x = i * slot + (slot - bw) / 2, y1 = yv(Math.max(v, 0)), y2 = yv(Math.min(v, 0));
      var hgt = Math.max(v ? 2 : 0, y2 - y1);
      var col = o.kind === 'out' ? '#b07a4a' : o.kind === 'in' ? '#c8302a' : (v >= 0 ? '#c8302a' : '#2f8f4e');
      var on = i === o.sel;
      if (v) svg += '<rect x="' + x.toFixed(1) + '" y="' + (v >= 0 ? zero - hgt : zero).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + hgt.toFixed(1) +
        '" rx="4" fill="' + col + '" opacity="' + (on ? 1 : 0.5) + '"/>';
      svg += '<text x="' + (i * slot + slot / 2).toFixed(1) + '" y="' + (H - 8) + '" text-anchor="middle" font-size="12" fill="' + (on ? '#2b1d16' : '#8c7b70') + '"' + (on ? ' font-weight="700"' : '') + '>' + (i + 1) + '</text>';
      svg += '<rect class="bm-hit" ' + o.attr + '="' + i + '" x="' + (i * slot).toFixed(1) + '" y="0" width="' + slot.toFixed(1) + '" height="' + H + '" fill="transparent"><title>' + (i + 1) + '月</title></rect>';
    });
    return svg + '</svg>';
  }

  function rankCard(byCat, outFen, inFen) {
    var k = L.rKind, list = byCat[k], total = k === 'out' ? outFen : inFen;
    var html = '<div class="card"><div class="cal-top"><div class="card-title" style="margin:0">' + (k === 'out' ? '钱花在哪了' : '钱从哪来') + '</div>' +
      seg('data-lr', k, [['out', '支出'], ['in', '收入']]) + '</div>';
    if (!list.length) return html + '<div class="empty" style="padding:14px 0">' + (k === 'out' ? '这段时间没有支出' : '这段时间没有收入') + '</div></div>';
    var max = list[0][1] || 1, c0 = findCat('life', k, list[0][0]);
    html += '<div class="rk-h">' + esc(c0[1]) + (k === 'out' ? '花得最多' : '来得最多') + '：' + yuan(list[0][1]) +
      '，占 <b class="hl">' + (total ? Math.round(list[0][1] * 100 / total) : 0) + '%</b></div>';
    return html + list.map(function (x) {
      var c = findCat('life', k, x[0]), pct = total ? Math.round(x[1] * 100 / total) : 0;
      return '<div class="rank-row">' + catBubble(c, 18) +
        '<span class="rk-n">' + esc(c[1]) + '</span>' +
        '<span class="rk-bar"><i class="t-' + c[3] + '" style="width:' + Math.max(4, Math.round(x[1] * 100 / max)) + '%"></i></span>' +
        '<span class="rk-v">' + yuan(x[1]) + '<small>' + pct + '%</small></span></div>';
    }).join('') + '</div>';
  }

  function loanCard() {
    var s = C.loanSummary(S.get().records);
    if (!s.any) return '';
    // 一个人一块：名字标签、还差多少，下面一条槽填的是已经还了多少
    function part(list, mine) {
      if (!list.length) return '';
      return '<div class="loan-h"><b>' + (mine ? '我欠的' : '欠我的') + '</b><span>' + list.length + ' 人 · ' + yuan(mine ? s.oweFen : s.owedFen) + '</span></div>' + list.map(function (x) {
        var p = s.people[x.who], all = mine ? p.borrow : p.lend, back = mine ? p.repay : p.collect;
        return '<div class="loan-p ' + (mine ? 'owe' : 'owed') + '"><div class="lp-t">' + personTag(x.who) + '<b>' + yuan(x.fen) + '</b></div>' +
          '<div class="lp-bar"><i style="width:' + (back ? Math.max(3, Math.round(back * 100 / all)) : 0) + '%"></i></div>' +
          '<div class="lp-s"><span>' + (back ? '还了 ' + yuan(back) : '还没还过') + '</span><span>一共借了 ' + yuan(all) + '</span></div></div>';
      }).join('');
    }
    var done = Object.keys(s.people).filter(function (w) { return !s.people[w].oweFen && !s.people[w].owedFen; });
    return '<div class="card loan-card"><div class="card-title">借钱还钱' +
      A.tip('按人分开算，所有日子加在一起：我欠某人 = 借他的 − 还他的；某人欠我 = 借给他的 − 他还我的。只按账本里记过的算，以前借的没记过的话，这里会算少。这些钱不算进收入、支出和结余。') + '</div>' +
      part(s.owed, false) + part(s.owe, true) +
      (done.length ? '<div class="loan-done"><em>两清</em>' + done.map(personTag).join('') + '</div>' : '') + '</div>';
  }

  document.getElementById('page-ledger').addEventListener('click', function (e) {
    if (window.Ledger.book() !== 'life') return;
    var b;
    if ((b = e.target.closest('[data-lmode]'))) { L.mode = b.dataset.lmode; L.sel = null; window.Ledger.render(); return; }
    if ((b = e.target.closest('[data-lm]')) && !b.disabled) { L.month = C.shiftMonth(L.month, Number(b.dataset.lm)); window.Ledger.render(); return; }
    if ((b = e.target.closest('[data-ly]')) && !b.disabled) { L.year = String(Number(L.year) + Number(b.dataset.ly)); L.sel = null; window.Ledger.render(); return; }
    if ((b = e.target.closest('[data-lt]'))) { L.tKind = b.dataset.lt; window.Ledger.render(); return; }
    if ((b = e.target.closest('[data-lr]'))) { L.rKind = b.dataset.lr; window.Ledger.render(); return; }
    if ((b = e.target.closest('[data-lbm]'))) { L.sel = Number(b.getAttribute('data-lbm')); window.Ledger.render(); return; }
    if ((b = e.target.closest('[data-lgo]'))) { L.mode = 'month'; L.month = b.dataset.lgo; window.Ledger.render(); window.scrollTo(0, 0); return; }
    var ed = e.target.closest('[data-ledit]');
    if (ed) { var rr = S.get().records.filter(function (q) { return q.id === ed.dataset.ledit && !q.deleted; })[0]; if (rr) edit(rr); }
  });

  window.Life = { personTag: personTag, loanHtml: loanHtml, open: open, close: close, edit: edit, renderLedger: renderLedger, monthBars: monthBars, LIFE: LIFE,
    cats: function (dir) { return catsOf('life', dir); }, findCat: findCat };
})();
