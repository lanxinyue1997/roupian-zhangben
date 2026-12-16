// 「+」记一笔：生活账本（支出 / 收入 / 借还）、经营账本（进货花钱 / 营业额）；从账本明细点进来就是「改一笔」
var B = require('../../lib/biz.js');
var bus = require('../../lib/bus.js');
var C = B.C, S = B.S;

var KEYS = ['1', '2', '3', 'del', '4', '5', '6', '+', '7', '8', '9', '-', 'again', '0', '.', 'ok'];
var lastCat = {};   // 每个账本、每个方向上次选的分类（小程序开着就一直记得）

Component({
  behaviors: [require('../../lib/ui.js')],
  data: { e: null, v: null },
  methods: {
    onLoad: function (q) {
      var E = { book: q && q.book === 'biz' ? 'biz' : (q && q.book === 'life' ? 'life' : bus.lastBook || 'life'),
        dir: 'out', cat: null, expr: '', date: B.today(), note: '', who: '', forPid: null, editId: null, old: null };
      this.E = E;
      var r = q && q.edit ? B.byId(q.edit) : null;
      if (r && !r.deleted) {
        // 改一笔：原来的金额、分类、日期、备注都填好；记的是哪种账不能换（要换就删了重记）
        E.editId = r.id; E.expr = C.fmt(r.amountFen); E.date = r.date; E.note = r.note || '';
        if (r.type === 'life') { E.book = 'life'; E.dir = C.isLoan(r) ? 'loan' : (r.dir === 'in' ? 'in' : 'out'); E.cat = r.cat; E.who = r.who || ''; }
        else if (r.type === 'purchase') { E.book = 'biz'; E.dir = 'out'; E.cat = r.category; E.forPid = r.oneTime ? '__once' : (r.productId || ''); }
        else if (r.type === 'extra') { E.book = 'biz'; E.dir = 'in'; E.cat = r.session || 'pm'; }
        E.old = JSON.parse(JSON.stringify(r));
        wx.setNavigationBarTitle({ title: '改一笔' });
      } else this.pickDefaultCat();
      this.draw();
    },
    onShow: function () {
      // 刚从「添加分类」回来：直接选上新加的分类
      var n = bus.newCat; if (!n || !this.E) return;
      bus.newCat = null;
      var E = this.E, book = E.book === 'biz' ? 'buy' : E.dir;
      if (n.book === book && n.id) { E.cat = n.id; E.forPid = this.defaultFor(); }
      this.draw();
    },

    pickDefaultCat: function () {
      var E = this.E, list = B.catsOf(E.book, E.dir), last = lastCat[E.book + E.dir];
      E.cat = last && list.some(function (c) { return c[0] === last; }) ? last : list[0][0];
      E.forPid = this.defaultFor();
    },
    // 经营支出默认算给谁：肉和粉面算给主打商品，其他算“通用”
    defaultFor: function () {
      var E = this.E;
      if (E.book !== 'biz' || E.dir !== 'out') return null;
      return B.defaultFor(E.cat);
    },

    /** 把要显示的东西一次算好 */
    draw: function () {
      var E = this.E, loan = E.dir === 'loan', st = B.st();
      var c = B.findCat(E.book, E.dir, E.cat);
      var inDir = loan ? B.loanDir(E.cat) === 'in' : E.dir === 'in';
      var hasOp = /[+\-]/.test(E.expr.slice(1)), val = C.evalAmount(E.expr);
      var dirs = E.editId && (E.book === 'biz' || loan) ? [] :
        [{ id: 'out', name: E.book === 'biz' ? '进货花钱' : '支出' }, { id: 'in', name: E.book === 'biz' ? '营业额' : '收入' }]
          .concat(E.book === 'life' && !E.editId ? [{ id: 'loan', name: '借还' }] : []);
      var v = {
        edit: !!E.editId, bookName: E.book === 'biz' ? '经营账本' : '生活账本', dirs: dirs,
        cats: loan ? [] : B.catsOf(E.book, E.dir).map(function (x) { return { id: x[0], name: x[1], icon: B.icon(x[2]) }; }),
        canAdd: !loan && (E.book === 'life' || E.dir === 'out'),
        loan: loan ? B.LIFE.loan.map(function (x) { return { id: x[0], name: x[1], icon: B.icon(x[2]), side: x[3], inOut: x[4] }; }) : null,
        cn: E.book === 'biz' && E.dir === 'in' ? c[1] + '营业额' : c[1], cnIcon: B.icon(c[2]),
        amt: '¥' + (E.expr || '0').replace(/-/g, '−'), eq: hasOp && !isNaN(val) ? '= ' + B.yuan(val) : '', inDir: inDir,
        dateText: B.dateLabel(E.date),
        text: loan ? E.who : E.note, max: loan ? 12 : 40,
        ph: loan ? B.LOAN_ASK[E.cat] : E.book === 'biz' && E.dir === 'out' && E.cat === 'other' ? '买了什么（要写）' : '备注（可不填）',
        fors: E.book === 'biz' && E.dir === 'out' ? [{ id: '', name: '通用' }].concat(st.products.map(function (p) { return { id: p.id, name: p.name }; }), [{ id: '__once', name: '一次性' }]) : null,
        who: loan ? this.whoChips() : null,
        keys: KEYS
      };
      this.setData({ e: { book: E.book, dir: E.dir, cat: E.cat, forPid: E.forPid, who: E.who.trim() }, v: v });
    },
    // 名字小按钮：还钱时列出我欠着的人，收钱时列出欠我的人，其他时候列出最近记过的人
    whoChips: function () {
      var E = this.E, sm = C.loanSummary(S.get().records), list = [], head = '常用';
      if (E.cat === 'repay') { head = '我欠'; list = sm.owe.map(function (x) { return { who: x.who, text: x.who + ' ' + B.yuan(x.fen) }; }); }
      else if (E.cat === 'collect') { head = '欠我'; list = sm.owed.map(function (x) { return { who: x.who, text: x.who + ' ' + B.yuan(x.fen) }; }); }
      else {
        var seen = {};
        S.get().records.slice().reverse().forEach(function (r) {
          var w = String(r.who || '').trim();
          if (!r.deleted && r.type === 'life' && w && !seen[w] && list.length < 8) { seen[w] = 1; list.push({ who: w, text: w }); }
        });
      }
      list = list.filter(function (x) { return x.who !== '没写名字'; });
      return list.length ? { head: head, list: list } : null;
    },

    onBook: function (e) {
      var b = e.currentTarget.dataset.id; if (b === this.E.book) return;
      this.E.book = b; this.E.dir = 'out'; this.pickDefaultCat(); this.draw();
    },
    onDir: function (e) {
      var d = e.currentTarget.dataset.id; if (d === this.E.dir) return;
      this.E.dir = d; this.pickDefaultCat(); this.draw();
    },
    onCat: function (e) { this.E.cat = e.currentTarget.dataset.id; this.E.forPid = this.defaultFor(); this.draw(); },
    onAddCat: function () {
      var E = this.E;
      wx.navigateTo({ url: '/pages/cat/cat?book=' + (E.book === 'biz' ? 'buy' : E.dir) });
    },
    onFor: function (e) { this.E.forPid = e.currentTarget.dataset.id; this.draw(); },
    onWho: function (e) { this.E.who = e.currentTarget.dataset.who; this.draw(); },
    onText: function (e) {
      if (this.E.dir === 'loan') { this.E.who = e.detail.value; this.setData({ 'e.who': this.E.who.trim() }); }
      else this.E.note = e.detail.value;
    },

    // 键盘：一个数最多 8 位整数、2 位小数；可以 12+5−3 这样加减
    onKey: function (ev) {
      var k = ev.currentTarget.dataset.k;
      if (k === 'ok') { this.save(false); return; }
      if (k === 'again') { this.save(true); return; }
      if (k === 'delete') { this.deleteEdit(); return; }
      var e = this.E.expr, cur = e.split(/[+\-]/).pop();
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
        if (/[+\-]$/.test(e) || /\.$/.test(e)) e = e.slice(0, -1);
        e += k;
      } else if (k === 'del') e = e.slice(0, -1);
      this.E.expr = e;
      this.draw();
    },

    // ----- 记到哪一天（今天以后的不能选） -----
    onDate: function () {
      var td = B.today(), E = this.E;
      this.openSheet({ kind: 'date', date: E.date, today: td,
        quick: [[td, '今天'], [B.addDays(td, -1), '昨天'], [B.addDays(td, -2), '前天']].map(function (q) { return { d: q[0], name: q[1] }; }) });
    },
    onPickDate: function (e) {
      var d = e.currentTarget.dataset.d || e.detail.value;
      if (!d || d > B.today()) return;
      this.E.date = d; this.closeSheet(); this.draw();
    },

    save: function (again) {
      var E = this.E, fen = C.evalAmount(E.expr);
      if (isNaN(fen) || fen <= 0) { this.say(E.expr ? '算出来要大于 0 才能记' : '先按数字填金额'); return; }
      var note = E.note.trim(), c = B.findCat(E.book, E.dir, E.cat);
      if (E.editId) { this.saveEdit(fen, note, c); return; }
      bus.lastBook = E.book;
      var name = c[1], tail = E.date === B.today() ? '' : '（记到 ' + B.dateLabel(E.date) + '）', msg;
      if (E.dir === 'loan') {
        var who = E.who.trim();
        if (!who) { this.say(B.LOAN_ASK[c[0]].replace('？写名字', '？请写上名字')); return; }
        var d = B.loanDir(c[0]);
        S.add({ type: 'life', date: E.date, dir: d, cat: c[0], amountFen: fen, note: '', who: who });
        lastCat.lifeloan = c[0];
        msg = '已记：' + B.loanPhrase(c[0], who) + ' ' + (d === 'in' ? '+' : '-') + B.yuan(fen) + tail;
      } else {
        if (E.book === 'life') {
          S.add({ type: 'life', date: E.date, dir: E.dir, cat: c[0], amountFen: fen, note: note });
        } else if (E.dir === 'out') {
          if (c[0] === 'other' && !note) { this.say('请在备注里写一下买了什么'); return; }
          B.addPurchase({ cat: c[0], fen: fen, note: note, forPid: E.forPid, date: E.date });
          if (E.forPid === '__once') tail += '（一次性）';
        } else {
          // 从「+」补记的营业额：自己选的时段，没有具体时间
          S.add({ type: 'extra', date: E.date, session: c[0], periodManual: true, noTime: true, amountFen: fen, note: note });
          name += '营业额';
        }
        lastCat[E.book + E.dir] = c[0];
        msg = '已记：' + name + (note ? '·' + note : '') + ' ' + (E.dir === 'in' ? '+' : '') + B.yuan(fen) + tail;
      }
      wx.vibrateShort({ type: 'light' });
      if (again) { E.expr = ''; E.note = ''; E.who = ''; this.draw(); this.toast(msg, 2500); return; }
      bus.toast = { text: msg, ms: 3000 };
      wx.navigateBack();
    },

    // ----- 改一笔 / 删一笔 -----
    saveEdit: function (fen, note, c) {
      var E = this.E, old = E.old, patch = { amountFen: fen, date: E.date, note: note };
      if (old.type === 'life') {
        if (E.dir === 'loan') {
          var who = E.who.trim();
          if (!who) { this.say('请写上是谁'); return; }
          patch.who = who; patch.note = ''; patch.dir = B.loanDir(c[0]);
        } else patch.dir = E.dir;
        patch.cat = c[0];
      } else if (old.type === 'purchase') {
        if (c[0] === 'other' && !note) { this.say('请在备注里写一下买了什么'); return; }
        var pr = B.st().products.filter(function (p) { return p.id === E.forPid; })[0];
        patch.category = c[0]; patch.oneTime = E.forPid === '__once';
        patch.productId = pr ? pr.id : ''; patch.productName = pr ? pr.name : '';
      } else if (old.type === 'extra') {
        patch.session = c[0]; patch.periodManual = true;
      }
      // 撤销用：把这些字段改回原来的样子
      var back = {}, id = E.editId;
      Object.keys(patch).forEach(function (k) { back[k] = old[k]; });
      S.update(id, patch);
      bus.toast = { text: '改好了：' + B.editText(B.byId(id)), ms: 5000,
        act: { label: '撤销', fn: function () { S.update(id, back); return '已改回原来的'; } } };
      wx.navigateBack();
    },
    deleteEdit: function () {
      var id = this.E.editId, r = B.byId(id);
      if (!r) { wx.navigateBack(); return; }
      var text = B.editText(r);
      S.remove(id);
      bus.toast = { text: '已删除 ' + text, ms: 5000, act: { label: '撤销', fn: function () { S.restore(id); return '已找回 ' + text; } } };
      wx.navigateBack();
    }
  }
});
