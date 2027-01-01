/*
 * tidy.js —— 「查一查」：把像是记错地方的账一条条摆出来，点一下就挪过去、改过去；记完一笔的当场提醒也在这
 * 哪几笔像记错，是 check.js 算的。这里只管显示和照做（都能撤销）。
 */
(function () {
  'use strict';
  var C = window.Calc, S = window.Store, A = window.App, K = window.Check;
  var $ = A.$, esc = A.esc, yuan = A.yuan, ic = A.ic;

  function all() { return K.scan(S.get().records, A.settings()); }
  function rec(id) { return S.get().records.filter(function (r) { return r.id === id; })[0]; }
  /** 这几笔看过了，以后不再提 */
  function see(ids, off) {
    var st = A.settings(), m = st.seen || (st.seen = {});
    [].concat(ids).forEach(function (i) { if (off) delete m[i]; else m[i] = 1; });
    S.save();
  }
  function icon(r) { if (r.type === 'purchase') return A.cb(A.buyIcon(r), 's', 20); var c = window.Life.findCat('life', r.dir === 'in' ? 'in' : 'out', r.cat); return A.cb(c[2], c[3], 20); }
  /** 一笔账写成名字：借还带人名标签，别的是分类（买的东西是名字） */
  function head(r) {
    if (r.type === 'purchase') return '<b>' + esc(A.purchaseText(r)) + '</b>';
    if (C.isLoan(r)) return window.Life.loanHtml(r.cat, r.who);
    return '<b>' + esc(window.Life.findCat('life', r.dir === 'in' ? 'in' : 'out', r.cat)[1]) + '</b>' + window.Life.subTag(r.sub) + (r.note ? '<span class="li-note">' + esc(r.note) + '</span>' : '');
  }
  function book(r) { return r.type === 'purchase' ? '经营账本' : C.isLoan(r) ? '借钱还钱' : '生活账本'; }
  function toHtml(x) {
    var r = rec(x.id), n = Object.assign({}, r, x.patch), moved = book(n) !== book(r);
    if (x.del) return '<span class="muted">同一天有一笔一模一样的</span>';
    return ic('right', 16) + (moved ? '<span class="td-k">' + book(n) + '</span>' : '') + (x.rule === 'tool' ? '<b>工具大件</b>' : icon(n) + (x.need ? { lend: '<b>别人借了我的钱</b>', borrow: '<b>我借了别人的钱</b>', repay: '<b>我还了别人的钱</b>', collect: '<b>别人还了我的钱</b>' }[n.cat] : head(n)));
  }
  function yes(x) { return x.del ? '删掉这笔' : x.rule === 'cat' || x.rule === 'tool' ? '改过去' : '挪过去'; }
  function no(x) { return x.del ? '都留着' : '没记错'; }

  /** 照着做，返回怎么退回去 */
  function fix(list) {
    var olds = [], dels = [];
    list.forEach(function (x) {
      var r = rec(x.id), back = {};
      if (!r || r.deleted) return;
      if (x.del) { S.remove(x.id); dels.push(x.id); return; }
      Object.keys(x.patch).forEach(function (k) { back[k] = r[k]; });
      S.update(x.id, x.patch); olds.push([x.id, back]);
    });
    return function () { olds.forEach(function (o) { S.update(o[0], o[1]); }); dels.forEach(function (i) { S.restore(i); }); };
  }
  function done(list, text, after) {
    var back = fix(list);
    A.refresh(); if (after) after();
    A.toast(text, 5000, { label: '撤销', fn: function () { back(); A.refresh(); if (after) after(); A.toast('已改回原来的'); } });
  }
  function doneText(x) { return x.del ? '删了一笔' : x.rule === 'loan' ? '记到借钱还钱了：' + window.Life.loanPhrase(x.patch.cat, x.patch.who) : x.rule === 'stall' ? '挪到经营账本了' : x.rule === 'home' ? '挪到生活账本了' : '改好了'; }
  function one(x, after) { if (x.need) askWho(x, function (y) { one(y, after); }, after); else done([x], doneText(x), after); }

  /** 认不出是谁：先问名字 */
  function askWho(x, then, back) {
    var l = K.names(S.get().records).slice(0, 12);
    A.openSheet('<h3>' + window.Life.LOAN_ASK[x.patch.cat].replace('？写名字', '？') + '</h3>' +
      (l.length ? '<div class="td-w">' + l.map(function (n) { return '<button type="button" data-w="' + esc(n) + '">' + window.Life.personTag(n) + '</button>'; }).join('') + '</div>' : '') +
      '<div class="sub-add"><input id="tdN" maxlength="12" autocomplete="off" placeholder="' + (l.length ? '或者写一个名字' : '写名字') + '" aria-label="名字"><button class="btn btn-soft" id="tdY">确定</button></div>' +
      '<button class="btn btn-ghost big wide" id="tdC">先不弄</button>');
    function go(w) { A.closeSheet(); then(Object.assign({}, x, { need: false, patch: Object.assign({}, x.patch, { who: w }) })); }
    var box = $('sheet').querySelector('.td-w');
    if (box) box.onclick = function (e) { var b = e.target.closest('[data-w]'); if (b) go(b.dataset.w); };
    $('tdY').onclick = function () { var w = $('tdN').value.trim(); if (!w) { A.toast('写个名字'); $('tdN').focus(); return; } go(w); };
    $('tdC').onclick = function () { A.closeSheet(); if (back) back(); };
  }

  // ---------- 查一查（弹出面板） ----------
  function sure(x) { return !x.need && !x.del; }   // 「都照做」只做有把握的；删、要问名字的，一条条点
  function open() {
    var l = all(), n = l.filter(sure).length, old = $('sheet').querySelector('.td-l'), top = old ? old.scrollTop : 0;
    var html = '<h3>' + (l.length ? '这 ' + l.length + ' 笔像是记错了地方' : '查一查') + '</h3><div class="td-l">' + (l.length ? K.ORDER.map(function (k) {
      var g = l.filter(function (x) { return x.rule === k; });
      return g.length ? '<div class="dd-sub">' + K.TITLE[k] + '</div>' + g.slice(0, 40).map(function (x) {
        var r = rec(x.id);
        return '<div class="td-i"><button type="button" class="td-r" data-te="' + esc(x.id) + '" aria-label="改这一笔">' + icon(r) + '<span class="li-main"><span class="li-t">' + head(r) + '</span><span class="li-s">' + Number(r.date.slice(5, 7)) + '月' + Number(r.date.slice(8)) + '日 · ' + book(r) + '</span></span>' +
          '<span class="amt' + (r.dir === 'in' ? ' up' : '') + '">' + (r.dir === 'in' ? '+' : '-') + C.fmt(r.amountFen) + '</span></button>' +
          '<div class="td-t">' + toHtml(x) + '</div>' +
          '<div class="td-a"><button type="button" class="btn btn-ghost" data-tn="' + esc(x.id) + '">' + no(x) + '</button><button type="button" class="btn btn-red" data-ty="' + esc(x.id) + '">' + yes(x) + '</button></div></div>';
      }).join('') : '';
    }).join('') : '<div class="empty">' + A.mascot(88) + '<p>都查过了，没有记错地方的</p></div>') + '</div>' +
      '<div class="row2">' + (n > 1 ? '<button class="btn btn-ghost big" id="tdX">关闭</button><button class="btn btn-red big" id="tdA">都照做（' + n + ' 笔）</button>' : '<button class="btn btn-ghost big" id="tdX">关闭</button><button class="btn btn-soft big" id="tdAi">让小管家再看看</button>') + '</div>';
    A.openSheet(html);
    var box = $('sheet').querySelector('.td-l'); box.scrollTop = top;
    box.onclick = function (e) {
      var b = e.target.closest('[data-ty],[data-tn],[data-te]'); if (!b) return;
      var id = b.dataset.ty || b.dataset.tn || b.dataset.te, x = l.filter(function (q) { return q.id === id; })[0]; if (!x) return;
      if (b.dataset.ty) one(x, again);
      else if (b.dataset.te) { A.closeSheet(); window.Life.edit(rec(id)); }
      else { see(id); A.refresh(); again(); A.toast('好，这笔不再提', 4000, { label: '撤销', fn: function () { see(id, true); A.refresh(); again(); } }); }
    };
    $('tdX').onclick = A.closeSheet;
    if ($('tdA')) $('tdA').onclick = function () { var s = l.filter(sure); done(s, '改好了 ' + s.length + ' 笔', again); };
    if ($('tdAi')) $('tdAi').onclick = function () { A.closeSheet(); window.AI.open({ ask: '帮我查查账' }); };
  }
  function again() { if (A.page() === 'ledger') open(); }   // 已经走到别的页了，就不再弹出来

  // ---------- 提醒 ----------
  /** 账本页最上面的一条：有像记错的才出现 */
  function nag() {
    var n = all().length;
    return n ? '<button class="backup-nag tidy-nag" id="goTidy">' + ic('edit', 20) + '<span>有 <b>' + n + '</b> 笔像是记错了地方</span>' + ic('right', 18) + '</button>' : '';
  }
  /** 刚记完的这一笔像是记错了地方：提示条上带个按钮。返回有没有提醒 */
  function hint(id, said) {
    var x = K.scan(S.get().records, A.settings(), { ids: [id] })[0]; if (!x) return false;
    var t = { loan: ['像是借钱还钱', '记到借还'], stall: ['像是摊上买的', '挪到摊上'], home: ['像是家里花的', '挪到家里'], tool: ['像是能用很久的', '算工具大件'], dup: ['今天记过一笔一样的', '删掉这笔'] }[x.rule] ||
      ['', '改成' + window.Life.findCat('life', rec(id).dir === 'in' ? 'in' : 'out', x.patch.cat)[1]];
    A.toast(said + (t[0] ? '。' + t[0] : ''), 7000, { label: t[1], fn: function () { one(x); } });
    return true;
  }

  window.Tidy = { open: open, nag: nag, hint: hint, see: see, all: all, rec: rec };
})();
