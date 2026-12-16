// 自己加分类：起个名字（最多 4 个字）、挑个图标；不用的可以藏起来（以前记的账还在）
var B = require('../../lib/biz.js');
var bus = require('../../lib/bus.js');
var BOOK_NAME = { out: '家里支出', 'in': '家里收入', buy: '摊上进货' };

Component({
  behaviors: [require('../../lib/ui.js')],
  data: { bookName: '', name: '', pick: '', pickIcon: '', pool: [], mine: [] },
  methods: {
    onLoad: function (q) {
      this.book = q && BOOK_NAME[q.book] ? q.book : 'out';
      this.setData({ bookName: BOOK_NAME[this.book], pool: B.POOL.map(function (k) { return { k: k, icon: B.icon(k) }; }) });
      this.drawMine();
    },
    drawMine: function () {
      this.setData({ mine: B.customCats(this.book).map(function (c) { return { id: c[0], name: c[1], icon: B.icon(c[2]) }; }) });
    },
    onName: function (e) { this.setData({ name: e.detail.value }); },
    onPick: function (e) { var k = e.currentTarget.dataset.k; this.setData({ pick: k, pickIcon: B.icon(k) }); },
    onHide: function (e) {
      var c = B.hideCustomCat(e.currentTarget.dataset.id); if (!c) return;
      this.drawMine();
      this.toast('「' + c.name + '」不显示了，以前记的账还在', 3000);
    },
    onOk: function () {
      var r = B.addCustomCat(this.book, this.data.name, this.data.pick);
      if (r.error) { this.say(r.error); return; }
      bus.newCat = { book: this.book, id: r.id };
      bus.toast = { text: '加好了：' + r.name, ms: 2000 };
      wx.navigateBack();
    },
    onCancel: function () { wx.navigateBack(); }
  }
});
