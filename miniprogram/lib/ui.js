// 各页共用的小功能：底部小提示（可以带「撤销」按钮）、灰色感叹号说明、弹出面板、底部导航选中哪个
var bus = require('./bus.js');

module.exports = Behavior({
  data: { toast: null, sheet: null },
  lifetimes: {
    detached: function () { clearTimeout(this._toastTimer); }
  },
  methods: {
    /** 底部小提示：出现 → 停一会儿 → 自动消失。act = { label: '撤销', fn } */
    toast: function (text, ms, act) {
      var self = this;
      this._toastAct = act || null;
      this.setData({ toast: { text: text, act: act ? act.label : '' } });
      clearTimeout(this._toastTimer);
      this._toastTimer = setTimeout(function () { self._toastAct = null; self.setData({ toast: null }); }, ms || 1800);
    },
    hideToast: function () { clearTimeout(this._toastTimer); this._toastAct = null; if (this.data.toast) this.setData({ toast: null }); },
    onToastAct: function () {
      var fn = this._toastAct && this._toastAct.fn;
      this.hideToast();
      if (fn) fn();
    },
    /** 别的页面留下来要说的话（比如「+」记完一笔） */
    takeBusToast: function () {
      var t = bus.toast; if (!t) return;
      bus.toast = null;
      var self = this, act = t.act;
      // 别的页留下的「撤销」：做完以后这一页也要刷新；fn 返回一句话就再提示一下
      this.toast(t.text, t.ms, act ? { label: act.label, fn: function () {
        var msg = act.fn();
        if (self.refresh) self.refresh();
        if (msg) self.toast(msg);
      } } : null);
    },
    /** 灰色感叹号：点一下看说明 */
    onTip: function (e) {
      wx.showModal({ title: e.currentTarget.dataset.title || '说明', content: e.currentTarget.dataset.tip, showCancel: false, confirmText: '知道了', confirmColor: '#c8302a' });
    },
    openSheet: function (sheet) { this.hideToast(); this.setData({ sheet: sheet }); this.tabBarHidden(true); },
    closeSheet: function () { this.setData({ sheet: null }); this.tabBarHidden(false); },
    /** 弹出面板时把底部导航先藏起来，免得挡住面板下面的按钮 */
    tabBarHidden: function (h) {
      var bar = typeof this.getTabBar === 'function' ? this.getTabBar() : null;
      if (bar && bar.data.hidden !== h) bar.setData({ hidden: h });
    },
    noop: function () {},
    /** 弹出面板里的输入框：data-k="sheet.amount" 这样写，输入什么就存到哪 */
    onSheetInput: function (e) { var o = {}; o[e.currentTarget.dataset.k] = e.detail.value; this.setData(o); },
    selectTab: function (i) {
      var bar = typeof this.getTabBar === 'function' ? this.getTabBar() : null;
      if (bar) bar.setData({ selected: i });
    },
    say: function (text) { wx.showToast({ title: text, icon: 'none' }); }
  }
});
