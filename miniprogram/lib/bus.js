// 页面之间传话用：比如「+」记完一笔关掉后，回到的那一页要弹出“已记：xx（撤销）”
// 小程序里每个文件只加载一次，所以这里的东西各页共用。
module.exports = {
  toast: null,       // { text, ms, act: { label, fn } }：下一个打开（onShow）的页面弹出来
  newCat: null,      // { book, id }：刚加的分类，回到「+」时直接选上它
  ledgerBook: 'biz', // 账本页正在看哪个账本（点「+」时决定默认记到哪个账本）
  lastBook: 'life',  // 「+」上次记到哪个账本
  addProd: false     // 首页点了“添加销售商品”：到店铺页直接新建一个商品
};
