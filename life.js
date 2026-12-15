/*
 * life.js —— 中间的「+」：记一笔（生活账 / 经营账都在这里记），以及账本页里的「生活账本」
 *
 * 生活账的记录长这样：{ type: 'life', date, dir: 'out'|'in', cat, amountFen, note, who（借还才有：跟谁） }
 * 它不会算进摆摊的利润（calc.js 的 summarizeRange 会跳过它）。
 * 经营账从这里记，和首页的快捷按钮记的是同一种记录：支出 → purchase，收入 → extra（营业额）。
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
  function loanDir(cat) { return cat === 'borrow' || cat === 'collect' ? 'in' : 'out'; }
  var BIZ_COLOR = { meat: 'r', noodle: 'o', gas: 'y', seasoning: 'n', pack: 'b', other: 's' };
  function bizCats(dir, all) {
    if (dir === 'in') return [['am', '早市', 'sunrise', 'y'], ['noon', '午市', 'sun', 'o'], ['pm', '晚市', 'moon', 'p']];
    return A.buyCats(all).map(function (c) { return [c[0], c[1], c[2], BIZ_COLOR[c[0]] || 's']; });
  }
  /** 一个账本一个方向的分类：自带的 + 家里人自己加的（「其他」永远在最后）。all = 连藏起来的也要（显示老账用） */
  function catsOf(book, dir, all) {
    if (book !== 'life') return bizCats(dir, all);
    var base = LIFE[dir];
    if (dir === 'loan') return base;
    return base.slice(0, base.length - 1).concat(A.customCats(dir, all), [base[base.length - 1]]);
  }
  function findCat(book, dir, id) {
    var list = catsOf(book, dir, true);
    var hit = list.filter(function (c) { return c[0] === id; })[0];
    if (!hit && book === 'life') hit = LIFE.loan.filter(function (c) { return c[0] === id; })[0];
    return hit || list[list.length - 1];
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
  var lastBook = 'life';   // 上次记到哪个账本

  function open(opt) {
    opt = opt || {};
    E = { book: opt.book || lastBook, dir: 'out', cat: null, expr: '', date: A.today(), note: '', who: '', forPid: null };
    pickDefaultCat();
    var r = opt.edit;
    if (r) {
      // 改一笔：把原来的金额、分类、日期、备注都填好；记的是哪种账不能换（要换就删了重记）
      E.editId = r.id; E.expr = C.fmt(r.amountFen); E.date = r.date; E.note = r.note || '';
      if (r.type === 'life') { E.book = 'life'; E.dir = C.isLoan(r) ? 'loan' : (r.dir === 'in' ? 'in' : 'out'); E.cat = r.cat; E.who = r.who || ''; }
      else if (r.type === 'purchase') { E.book = 'biz'; E.dir = 'out'; E.cat = r.category; E.forPid = r.oneTime ? '__once' : (r.productId || ''); }
      else if (r.type === 'extra') { E.book = 'biz'; E.dir = 'in'; E.cat = r.session || 'pm'; }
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
    var key = E.book + E.dir;
    var list = catsOf(E.book, E.dir), last = lastCat[key];
    E.cat = last && list.some(function (c) { return c[0] === last; }) ? last : list[0][0];
    E.forPid = defaultFor();
  }
  // 经营支出默认算给谁：肉和粉面算给主打商品，其他算“通用”（和首页的规则一样）
  function defaultFor() {
    if (E.book !== 'biz' || E.dir !== 'out') return null;
    var st = A.settings(), mainF = C.findSku(st, st.mainSkuId);
    return (E.cat === 'meat' || E.cat === 'noodle') && mainF ? mainF.product.id : '';
  }

  function draw() {
    var box = $('entry'); if (!box) return;
    var cats = catsOf(E.book, E.dir), st = A.settings();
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
        '<button data-dir="out" role="tab" aria-selected="' + (E.dir === 'out') + '"' + (E.dir === 'out' ? ' class="on"' : '') + '>' + (E.book === 'biz' ? '进货花钱' : '支出') + '</button>' +
        '<button data-dir="in" role="tab" aria-selected="' + (E.dir === 'in') + '"' + (E.dir === 'in' ? ' class="on"' : '') + '>' + (E.book === 'biz' ? '营业额' : '收入') + '</button>' +
        (E.book === 'life' && !E.editId ? '<button data-dir="loan" role="tab" aria-selected="' + (E.dir === 'loan') + '"' + (E.dir === 'loan' ? ' class="on"' : '') + '>借还</button>' : '') +
      '</div>') +
      (E.dir === 'loan' ? loanGrid() :
      '<div class="en-cats' + (cats.length <= 6 ? ' few' : '') + '" id="enCats">' + cats.map(function (c) {
        return '<button class="en-cat' + (c[0] === E.cat ? ' on' : '') + '" data-cat="' + c[0] + '" aria-pressed="' + (c[0] === E.cat) + '">' +
          catBubble(c) + '<span>' + esc(c[1]) + '</span></button>';
      }).join('') +
      (E.book === 'life' || E.dir === 'out' ? '<button class="en-cat en-add" id="enAddCat" aria-label="自己加一个分类"><span class="cb">' + ic('plus', 24) + '</span><span>添加</span></button>' : '') +
      '</div>') +
      '<div class="en-pad">' +
        '<div class="en-amt">' +
          '<span class="en-cn" id="enCn"></span>' +
          '<span class="en-num ' + (E.dir === 'in' ? 'in' : 'out') + '"><b id="enAmt"></b><small id="enEq"></small></span>' +
        '</div>' +
        '<div class="en-meta">' +
          '<button class="en-date" id="enDate">' + ic('cal', 18) + '<span id="enDateT"></span></button>' +
          '<input id="enNote" type="text" autocomplete="off" aria-label="' + (E.dir === 'loan' ? '跟谁' : '备注') + '" maxlength="' + (E.dir === 'loan' ? 12 : 40) + '">' +
        '</div>' +
        (E.dir === 'loan' ? '<div class="en-for" id="enWho"></div>' : '') +
        (E.book === 'biz' && E.dir === 'out' ?
          '<div class="en-for" id="enFor"><span>算给' + A.tip('选了商品，这笔钱只算进它的成本；「通用」按营业额比例分给所有商品；「一次性」是摊车、广告这类，不算进当天利润和单份成本，只算进总账和回本。') + '</span>' +
            '<button data-for="">通用</button>' +
            st.products.map(function (p) { return '<button data-for="' + esc(p.id) + '">' + esc(p.name) + '</button>'; }).join('') +
            '<button data-for="__once" class="once">一次性</button></div>' : '') +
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
      if (E.dir === 'loan') { E.who = note.value; markWho(); } else E.note = note.value;
    };
    refreshPad();
    var on = box.querySelector('.en-cat.on');
    if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest' });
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
    if (E.cat === 'repay') { head = '我欠'; list = sm.owe.map(function (x) { return [x.who, x.who + ' ' + yuan(x.fen)]; }); }
    else if (E.cat === 'collect') { head = '欠我'; list = sm.owed.map(function (x) { return [x.who, x.who + ' ' + yuan(x.fen)]; }); }
    else {
      var seen = {};
      S.get().records.slice().reverse().forEach(function (r) {
        var w = String(r.who || '').trim();
        if (!r.deleted && r.type === 'life' && w && !seen[w] && list.length < 8) { seen[w] = 1; list.push([w, w]); }
      });
    }
    list = list.filter(function (x) { return x[0] !== '没写名字'; });
    box.hidden = !list.length;
    box.innerHTML = '<span>' + head + '</span>' + list.map(function (x) {
      return '<button data-who="' + esc(x[0]) + '">' + esc(x[1]) + '</button>';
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
    $('enCn').innerHTML = catBubble(c, 20) + '<span>' + esc(E.book === 'biz' && E.dir === 'in' ? c[1] + '营业额' : c[1]) + '</span>';
    var num = $('enAmt').parentNode, inDir = loan ? loanDir(E.cat) === 'in' : E.dir === 'in';
    num.classList.toggle('in', inDir); num.classList.toggle('out', !inDir);
    var shown = (E.expr || '0').replace(/-/g, '−');
    $('enAmt').textContent = '¥' + shown;
    var hasOp = /[+\-]/.test(E.expr.slice(1));
    var v = C.evalAmount(E.expr);
    $('enEq').textContent = hasOp && !isNaN(v) ? '= ' + yuan(v) : '';
    $('enDateT').textContent = dateLabel(E.date);
    var isOther = E.cat === 'other';
    $('enNote').placeholder = loan ? LOAN_ASK[E.cat] : E.book === 'biz' && E.dir === 'out' && isOther ? '买了什么（要写）' : '备注（可不填）';
    if (loan) whoChips();
    var fr = $('enFor');
    if (fr) fr.querySelectorAll('[data-for]').forEach(function (b) {
      var on = b.dataset.for === E.forPid;
      b.classList.toggle('on', on); b.setAttribute('aria-pressed', on);
    });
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
      if (c[0] === 'other' && !note) { A.toast('请在备注里写一下买了什么'); $('enNote').focus(); return; }
      var st = A.settings(), once = E.forPid === '__once';
      var pr = st.products.filter(function (p) { return p.id === E.forPid; })[0];
      S.add({ type: 'purchase', date: E.date, category: c[0], amountFen: fen, note: note,
              productId: pr ? pr.id : '', productName: pr ? pr.name : '', oneTime: once });
      if (once) tail += '（一次性）';
    } else {
      // 从「+」补记的营业额：自己选的时段，没有具体时间
      S.add({ type: 'extra', date: E.date, session: c[0], periodManual: true, noTime: true, amountFen: fen, note: note });
      name += '营业额';
    }
    lastCat[E.book + E.dir] = c[0];
    A.toast('已记：' + name + (note ? '·' + note : '') + ' ' + (E.dir === 'in' ? '+' : '') + yuan(fen) + tail);
    if (window.navigator.vibrate) navigator.vibrate(25);
    A.refresh();
    if (again) { E.expr = ''; E.note = ''; $('enNote').value = ''; refreshPad(); }
    else close();
  }

  // ---------- 改一笔 / 删一笔（从账本明细点进来） ----------
  function editText(r) {
    if (r.type === 'purchase') return A.purchaseText(r) + ' ' + yuan(r.amountFen);
    if (r.type === 'extra') return (A.SESSION_NAME[r.session] || '') + '营业额 ' + yuan(r.amountFen);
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
      if (c[0] === 'other' && !note) { A.toast('请在备注里写一下买了什么'); $('enNote').focus(); return; }
      var pr = A.settings().products.filter(function (p) { return p.id === E.forPid; })[0];
      patch.category = c[0]; patch.oneTime = E.forPid === '__once';
      patch.productId = pr ? pr.id : ''; patch.productName = pr ? pr.name : '';
    } else if (old.type === 'extra') {
      patch.session = c[0]; patch.periodManual = true;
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
      A.openCatEditor(E.book === 'biz' ? 'buy' : E.dir, function (id) {
        if (!$('entry') || !E) return;
        if (id) { E.cat = id; E.forPid = defaultFor(); }
        else if (!catsOf(E.book, E.dir).some(function (c) { return c[0] === E.cat; })) pickDefaultCat();
        draw();
      });
      return;
    }
    if ((b = e.target.closest('[data-book]'))) {
      if (b.dataset.book === E.book) return;
      E.book = b.dataset.book; E.dir = 'out'; pickDefaultCat(); draw(); return;
    }
    if ((b = e.target.closest('[data-dir]'))) {
      if (b.dataset.dir === E.dir) return;
      E.dir = b.dataset.dir; pickDefaultCat(); draw(); return;
    }
    if ((b = e.target.closest('[data-cat]'))) {
      E.cat = b.dataset.cat; E.forPid = defaultFor();
      box.querySelectorAll('.en-cat, .loan-btn').forEach(function (x) {
        var on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on);
      });
      refreshPad(); return;
    }
    if ((b = e.target.closest('[data-who]'))) { E.who = b.dataset.who; $('enNote').value = E.who; markWho(); return; }
    if ((b = e.target.closest('[data-for]'))) { E.forPid = b.dataset.for; refreshPad(); return; }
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

  function renderLedger(el, prefix) {
    var td = A.today();
    if (!L.month) L.month = td.slice(0, 7);
    if (!L.year) L.year = td.slice(0, 4);
    var first = firstLife(), html = prefix || '';
    var top;
    if (L.mode === 'month') {
      top = navBtns('data-lm', L.month.slice(0, 4) + '年' + Number(L.month.slice(5)) + '月', L.month > first.slice(0, 7), L.month < td.slice(0, 7));
    } else {
      top = navBtns('data-ly', L.year + '年', L.year > first.slice(0, 4), L.year < td.slice(0, 4));
    }
    html += '<div class="cal-top life-top">' + seg('data-lmode', L.mode, [['month', '按月'], ['year', '按年']]) + top + '</div>';
    html += L.mode === 'month' ? monthView(td) : yearView(td);
    el.innerHTML = html;
  }

  function monthView(td) {
    var ym = L.month, cells = C.monthCells(ym), mnum = Number(ym.slice(5));
    var R = C.summarizeLife(S.get().records, cells.from, cells.to);
    var html = '<div class="hero-card">' +
      '<div class="hero-lbl">' + mnum + '月支出</div>' +
      '<div class="hero-num"><small>¥</small>' + C.fmt(R.outFen) + '</div>' +
      '<div class="hero-sub">生活开销，不算摆摊进货</div></div>' +
      '<div class="card"><div class="kv">' +
      '<div><span>收入</span><b>' + yuan(R.inFen) + '</b></div>' +
      '<div><span>结余' + A.tip(BAL_TIP) + '</span><b class="' + (R.balanceFen >= 0 ? 'up' : 'down') + '">' + yuan(R.balanceFen) + '</b></div>' +
      '</div></div>';
    if (!R.days.length) {
      return html + '<div class="card empty">' + A.mascot(88) + '<p>这个月还没记生活账。<br>点下面中间的「+」记一笔。</p></div>' + loanCard();
    }
    html += rankCard(R.byCat, R.outFen, R.inFen);
    html += loanCard();
    R.days.forEach(function (d) {
      html += '<div class="card life-day"><div class="ld-head"><span>' + dayHead(d.date) + '</span><span class="ld-sum">' +
        (d.inFen ? '<em class="up">收 ' + yuan(d.inFen) + '</em>' : '') + (d.outFen ? '<em>支 ' + yuan(d.outFen) + '</em>' : '') + '</span></div>' +
        d.items.map(function (r) {
          var c = findCat('life', r.dir === 'in' ? 'in' : 'out', r.cat), loan = C.isLoan(r);
          return '<div class="list-item tap" data-ledit="' + r.id + '" role="button" tabindex="0" aria-label="改这一笔">' + catBubble(c, 20) +
            '<div class="li-main"><span class="li-t">' + esc(loan ? loanPhrase(r.cat, r.who) : c[1]) + (r.note ? '<span class="li-note">' + esc(r.note) + '</span>' : '') + '</span>' +
            (loan ? '<span class="li-s">不计收支</span>' : '') + '</div>' +
            '<span class="amt' + (loan ? ' loan' : r.dir === 'in' ? ' up' : '') + '">' + (r.dir === 'in' ? '+' : '-') + C.fmt(r.amountFen) + '</span>' +
            '<button class="x" data-ldel="' + r.id + '" aria-label="删除">' + ic('x', 18) + '</button></div>';
        }).join('') + '</div>';
    });
    return html;
  }

  function yearView(td) {
    var y = L.year, Y = C.summarizeLifeYear(S.get().records, y, td);
    var isThis = y === td.slice(0, 4);
    var avgRule = Y.monthsCounted ? '平均每月 = 全年加起来 ÷ ' + Y.monthsCounted + ' 个月（从这一年第一次记账的月份算到' + (isThis ? '这个月' : '12 月') + '）。' : '';
    var html = '<div class="hero-card">' +
      '<div class="hero-lbl">' + y + '年支出</div>' +
      '<div class="hero-num"><small>¥</small>' + C.fmt(Y.outFen) + '</div>' +
      '<div class="hero-sub">' + (Y.monthsCounted ? '平均每月 ' + yuan(Y.avgOutFen) : '这一年还没记生活账') + '</div></div>' +
      '<div class="card"><div class="kv">' +
      '<div><span>收入</span><b>' + yuan(Y.inFen) + '</b></div>' +
      '<div><span>结余' + A.tip(BAL_TIP) + '</span><b class="' + (Y.balanceFen >= 0 ? 'up' : 'down') + '">' + yuan(Y.balanceFen) + '</b></div>' +
      '</div><div class="kv">' +
      '<div><span>月均收入</span><b>' + yuan(Y.avgInFen) + '</b></div>' +
      '<div><span>月均结余' + (avgRule ? A.tip(avgRule) : '') + '</span><b class="' + (Y.avgBalanceFen >= 0 ? 'up' : 'down') + '">' + yuan(Y.avgBalanceFen) + '</b></div>' +
      '</div></div>';
    if (!Y.monthsCounted) return html + '<div class="card empty">' + A.mascot(88) + '<p>' + y + '年还没有生活账。</p></div>' + loanCard();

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
    return html;
  }

  /** 12 个月的柱状图（经营账本也用它）。kind：out 支出（棕色）/ in 收入（红）/ bal、profit 正红负绿 */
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
    var max = list[0][1] || 1;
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
    function rows(list, mine) {
      return list.map(function (x) {
        return '<div class="loan-row"><span>' + esc(mine ? '欠 ' + x.who : x.who + ' 欠我') + '</span><b>' + yuan(x.fen) + '</b></div>';
      }).join('');
    }
    return '<div class="card loan-card"><div class="card-title">借钱还钱' +
      A.tip('按人分开算，所有日子加在一起：我欠某人 = 借他的 − 还他的；某人欠我 = 借给他的 − 他还我的。只按账本里记过的算，以前借的没记过的话，这里会算少。这些钱不算进收入、支出和结余。') + '</div>' +
      '<div class="kv"><div><span>我还欠别人</span><b>' + yuan(s.oweFen) + '</b></div>' +
      '<div><span>别人还欠我</span><b>' + yuan(s.owedFen) + '</b></div></div>' +
      (s.owe.length ? '<div class="loan-h">我欠的</div>' + rows(s.owe, true) : '') +
      (s.owed.length ? '<div class="loan-h">欠我的</div>' + rows(s.owed, false) : '') +
      (s.settled ? '<div class="loan-sub">已经两清的：' + s.settled + ' 人</div>' : '') +
      '<div class="loan-sub">记借钱还钱：点下面的「+」→「借还」</div></div>';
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
    var x = e.target.closest('[data-ldel]');
    if (x) {
      var id = x.dataset.ldel;
      var r = S.get().records.filter(function (q) { return q.id === id; })[0];
      if (!r) return;
      var c = findCat('life', r.dir === 'in' ? 'in' : 'out', r.cat);
      var text = (C.isLoan(r) ? loanPhrase(r.cat, r.who) : c[1]) + (r.note ? '·' + r.note : '') + ' ' + yuan(r.amountFen);
      S.remove(id);
      window.Ledger.render();
      A.toast('已删除 ' + text, 5000, { label: '撤销', fn: function () { S.restore(id); window.Ledger.render(); A.toast('已找回 ' + text); } });
      return;
    }
    var ed = e.target.closest('[data-ledit]');
    if (ed) { var rr = S.get().records.filter(function (q) { return q.id === ed.dataset.ledit && !q.deleted; })[0]; if (rr) edit(rr); }
  });

  window.Life = { open: open, close: close, edit: edit, renderLedger: renderLedger, monthBars: monthBars, LIFE: LIFE,
    cats: function (dir) { return catsOf('life', dir); }, findCat: findCat };
})();
