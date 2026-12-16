// 随摊记（微信小程序版）。数据格式和网页版「摆摊账本」一模一样，备份文件两边可以互相导入。
var Store = require('./lib/store.js').Store;

App({
  onLaunch: function () {
    Store.load();
  },
  onError: function (msg) {
    try { Store.logError({ ts: Date.now(), ver: 'mp1', msg: String(msg).slice(0, 300), where: 'mp' }); } catch (e) { /* 记错误不能再出错 */ }
  }
});
