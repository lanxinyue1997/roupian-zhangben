// 底部导航：今日 / 看板 / 「+」记账 / 账本 / 店铺（和网页版一样的顺序）
var B = require('../lib/biz.js');
var bus = require('../lib/bus.js');

Component({
  data: {
    selected: 0,
    hidden: false,
    list: [
      { path: '/pages/today/today', text: '今日', icon: 'today' },
      { path: '/pages/board/board', text: '看板', icon: 'chart' },
      { add: true, text: '记账' },
      { path: '/pages/ledger/ledger', text: '账本', icon: 'book' },
      { path: '/pages/shop/shop', text: '店铺', icon: 'shop' }
    ]
  },
  methods: {
    onTab: function (e) {
      var i = Number(e.currentTarget.dataset.i), it = this.data.list[i];
      if (it.add) {
        // 出摊中、或者在账本页看着经营账本时，默认记经营账；其他时候用上次记的那个账本
        var biz = !!B.current() || (this.data.selected === 3 && bus.ledgerBook === 'biz');
        wx.navigateTo({ url: '/pages/entry/entry' + (biz ? '?book=biz' : '') });
        return;
      }
      if (i !== this.data.selected) wx.switchTab({ url: it.path });
    }
  }
});
