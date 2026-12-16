// 随摊记（微信小程序版）。数据格式和网页版「摆摊账本」一模一样，备份文件两边可以互相导入。
var Store = require('./lib/store.js').Store;

App({
  onLaunch: function () {
    // 第一次打开（手机里还没有账本）：货架是空的，让用户自己加卖的东西，不预先放福鼎肉片
    var fresh = !wx.getStorageSync('fuding-zhangben-v1');
    var d = Store.load();
    if (fresh) { d.settings.products = []; d.settings.mainSkuId = null; Store.save(); }
  },
  onError: function (msg) {
    try { Store.logError({ ts: Date.now(), ver: 'mp-1.0.0', msg: String(msg).slice(0, 300), where: 'mp' }); } catch (e) { /* 记错误不能再出错 */ }
  }
});
