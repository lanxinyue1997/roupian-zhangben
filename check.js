/*
 * check.js —— 查一查：哪几笔像是记错了地方。全在手机里算，没网、没连小管家也能用（不碰页面，能单独测试）
 * 只提建议，动不动由人点；一笔最多提一条，拿不准的不提。
 *   loan 像是借钱还钱    stall 像是摊上买的    home 像是家里花的
 *   cat  分类放错了      tool  像是工具大件    dup   同一天记了两遍
 */
(function (root) {
  'use strict';
  var Calc = (root && root.Calc) || (typeof require === 'function' ? require('./calc.js').Calc || require('./calc.js') : null);
  // 还给银行、平台的是自己的账单，不算「借还」；「退还」「还有」「借书」也不是
  var NOT_LOAN = /花呗|借呗|白条|信用卡|月付|房贷|车贷|贷款|分期|还款|银行|利息|借书|借条|还是|还有|还行|还好|还没|还要|还剩|退还|返还|充电宝|单车/;
  var LOAN = /借|欠|还[我他她你了钱给\d]|还$|还.{1,4}(钱|的)$/;
  // 只有摆摊才会买的
  var STALL = /肉圆粉|一次性(碗|勺|筷|手套|杯)|打包(袋|盒)|外卖盒|摊位费|卤料|摆摊|出摊|进货|蒸笼|推车|挡风布|逆变器|招牌/;
  // 只有家里才会花的 → 放哪一类
  var HOME = [[/话费|宽带|流量/, 'phone'], [/学费|补习|幼儿园|奶粉|尿不湿|尿布|玩具|零花钱/, 'kid'], [/物业费/, 'house'], [/看病|医院|挂号|感冒药|药店|体检|看牙/, 'med'],
    [/买衣服|买鞋|裤子|裙子|袜子|内衣/, 'clothes'], [/红包/, 'hongbao'], [/礼金|份子|随礼|喜酒/, 'gift'], [/麻将/, 'mahjong'], [/猫粮|狗粮|猫砂/, 'pet'], [/香烟|买烟|白酒|啤酒/, 'wine'], [/电影|KTV/i, 'fun']];
  // 备注里有这些字，就该在这几类里的一类；第一个是建议挪去的
  var WORDS = [
    [/早饭|早餐|午饭|午餐|晚饭|晚餐|夜宵|外卖|火锅|烧烤|奶茶/, ['food', 'fruit', 'fun', 'trip', 'kid']], [/打车|滴滴|地铁|公交|高铁|动车|火车票|加油|停车费|过路费/, ['bus', 'trip']],
    [/话费|宽带/, ['phone', 'utility']], [/电费|水费|燃气费/, ['utility', 'house']], [/房租|房贷|物业费/, ['house']], [/看病|医院|挂号|感冒药|药店|体检|看牙/, ['med', 'kid', 'pet']],
    [/学费|补习|幼儿园|奶粉|尿布/, ['kid', 'study']], [/猫粮|狗粮|猫砂|宠物/, ['pet']], [/衣服|裤子|裙子|鞋子|买鞋/, ['clothes', 'shop', 'kid']], [/麻将/, ['mahjong', 'fun']], [/礼金|份子|随礼|喜酒/, ['gift', 'hongbao']],
    [/香烟|买烟|白酒|啤酒/, ['wine', 'food', 'fun']], [/洗衣液|洗发水|沐浴露|牙膏|纸巾/, ['daily', 'shop']], [/水果|苹果|香蕉|橘子|西瓜/, ['fruit', 'veg', 'food']], [/电影|KTV|唱歌/i, ['fun']], [/酒店|民宿|机票|门票/, ['trip', 'fun', 'bus']]
  ];
  var WORDS_IN = [[/工资|奖金/, ['salary', 'parttime']], [/退款|退货/, ['refund']], [/报销/, ['reimburse']], [/红包|压岁/, ['hongbao', 'gift']], [/理财|利息|分红/, ['invest']]];
  var TITLE = { loan: '像是借钱还钱', stall: '像是摊上买的', home: '像是家里花的', cat: '分类好像放错了', tool: '像是工具大件', dup: '好像记了两遍' };
  var DROP = /借给|借了|借|还给|还了|还|欠|转账|宝宝|开学|学费|看病|周转|应急|急用|房租|钱|款|元|块|的|给|我|[\d.,，。、~\-\s]/g;

  function live(records) { return records.filter(function (r) { return !r.deleted && r.date; }); }
  function bare(t) { return String(t || '').replace(/\s+/g, ''); }
  function first(list, t) { for (var i = 0; i < list.length; i++) if (list[i][0].test(t)) return list[i]; return null; }
  /** 记过的人，来往多的在前 */
  function names(records) {
    var n = {};
    live(records).forEach(function (r) { var w = String(r.who || '').trim(); if (w && r.type === 'life') n[w] = (n[w] || 0) + 1; });
    return Object.keys(n).sort(function (a, b) { return n[b] - n[a]; });
  }
  /** 从备注里认人：先找以前出现过的名字，再把「借」「钱」这些字去掉看剩什么；认不准就空着，让人自己写 */
  function whoFrom(note, list) {
    note = String(note || '');
    var hit = (list || []).filter(function (n) { return n && note.indexOf(n) >= 0; }).sort(function (a, b) { return b.length - a.length; })[0];
    if (hit) return hit;
    var left = note.replace(DROP, '');
    return left !== note.trim() && left.length && left.length <= 4 && /^[一-龥A-Za-z]+$/.test(left) ? left : '';
  }

  // ---------- 一笔账换个地方，要改哪几样（没有的写 undefined：存的时候会去掉） ----------
  function loanDir(cat) { return cat === 'borrow' || cat === 'collect' ? 'in' : 'out'; }
  function toLoan(cat, who) { return { type: 'life', cat: cat, dir: loanDir(cat), who: who || '', note: '', sub: undefined, category: undefined, oneTime: undefined }; }
  function toStall(note, o) {
    o = o || {};
    return { type: 'purchase', note: note, category: o.category || Calc.guessCat(note), oneTime: typeof o.oneTime === 'boolean' ? o.oneTime : Calc.isTool(note), dir: undefined, cat: undefined, who: undefined, sub: undefined };
  }
  function toHome(cat, dir, o) {
    o = o || {};
    return { type: 'life', dir: dir === 'in' ? 'in' : 'out', cat: cat || 'other', sub: o.sub || undefined, who: undefined, category: undefined, oneTime: undefined };
  }

  /**
   * 返回 [{ id, rule, patch 照做要改的, need 还缺名字, del 是删掉, twin 和哪一笔一样 }]，新的在前。
   * o.ids：只看这几笔（刚记完的那一笔）
   */
  function scan(records, settings, o) {
    o = o || {}; settings = settings || {};
    var seen = settings.seen || {}, all = live(records).filter(function (r) { return r.type === 'life' || r.type === 'purchase'; });
    var only = o.ids && o.ids.reduce(function (m, i) { m[i] = 1; return m; }, {}), ppl = names(records), out = [], same = {}, habit = {};
    var own = (settings.customCats || []).filter(function (c) { return c.book === 'buy' && !c.hidden && c.name.length > 1; });
    var mine = {}; (settings.customCats || []).forEach(function (c) { if (c.book !== 'buy') mine[c.id] = 1; });
    all.forEach(function (r) { if (r.type === 'life' && r.note) { var k = r.dir + '|' + r.cat + '|' + bare(r.note); habit[k] = (habit[k] || 0) + 1; } });
    function add(r, rule, patch, need) { out.push({ id: r.id, rule: rule, patch: patch, need: !!need }); }
    function loan(r, t, dir) {
      var back = /还|欠/.test(t), w = whoFrom(t, ppl);
      add(r, 'loan', toLoan(dir === 'in' ? (back ? 'collect' : 'borrow') : back ? 'repay' : 'lend', w), !w);
    }
    all.slice().sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : (a.ts || 0) - (b.ts || 0); }).forEach(function (r) {
      var life = r.type === 'life', t = bare([r.sub, r.note].filter(Boolean).join(' ')), key = [r.type, r.date, r.dir || '', r.cat || '', r.amountFen, r.who || '', t].join('|'), twin = same[key], m;
      same[key] = r.id;
      if (seen[r.id] || (only && !only[r.id])) return;
      if (life && Calc.isLoan(r)) { if (twin) out.push({ id: r.id, rule: 'dup', del: true, twin: twin }); return; }
      if (t && LOAN.test(t) && !NOT_LOAN.test(t)) { loan(r, t, life ? r.dir : 'out'); return; }
      if (life && r.dir !== 'in' && t) {
        var c = own.filter(function (x) { return t.indexOf(x.name) === 0; })[0];
        if (STALL.test(t) || c) { add(r, 'stall', toStall(r.note || r.sub, c ? { category: c.id, oneTime: c.kind ? c.kind === 'once' : undefined } : null)); return; }
        // 自己加的分类别乱猜；同样的写法记过 4 回以上，就是习惯这么记
        if (!mine[r.cat] && !(habit[r.dir + '|' + r.cat + '|' + bare(r.note)] >= 4) && (m = first(WORDS, t)) && m[1].indexOf(r.cat) < 0) { add(r, 'cat', { cat: m[1][0], sub: undefined }); return; }
      }
      if (life && r.dir === 'in' && r.cat === 'other' && t && (m = first(WORDS_IN, t))) { add(r, 'cat', { cat: m[1][0], sub: undefined }); return; }
      if (!life && t && !STALL.test(t) && (m = first(HOME, t))) { add(r, 'home', toHome(m[1], 'out')); return; }
      if (!life && !r.oneTime && r.amountFen >= 5000 && t && Calc.isTool(t) && !own.some(function (x) { return t.indexOf(x.name) === 0; })) { add(r, 'tool', { oneTime: true }); return; }
      if (twin && r.amountFen >= (life ? 2000 : 1) && r.cat !== 'mahjong' && (t || r.amountFen >= 5000)) out.push({ id: r.id, rule: 'dup', del: true, twin: twin });
    });
    return out.reverse();
  }

  var Check = { scan: scan, names: names, whoFrom: whoFrom, loanDir: loanDir, toLoan: toLoan, toStall: toStall, toHome: toHome, TITLE: TITLE, ORDER: ['loan', 'stall', 'home', 'cat', 'tool', 'dup'] };
  if (root) root.Check = Check;
  if (typeof module !== 'undefined' && module.exports) module.exports.Check = Check;
})(typeof window !== 'undefined' && window.document ? window : (typeof module !== 'undefined' ? module.exports : this));
