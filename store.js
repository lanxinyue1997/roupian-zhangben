/*
 * store.js —— 负责存数据、读数据
 *
 * 现在：存在手机浏览器自己的小仓库（localStorage）里。
 * 以后几个家人要共用一份数据时：只需要改这个文件，把数据同步到云端，
 * 页面和算钱公式基本不用动。
 *
 * 为了以后好合并，所有记账都存成“一条条流水”（像银行流水），每条都带：
 *   id（唯一编号）、ts（时间）、device（哪部手机记的）
 * 删除也不真删，只打一个 deleted 标记，几部手机的数据合并时不会打架。
 */
(function (root) {
  'use strict';
  var KEY = 'fuding-zhangben-v1';
  var data = null;
  // 同一份代码给网页和微信小程序用：网页存在浏览器里（localStorage），小程序存在微信里（wx.setStorageSync）
  var inWx = typeof wx !== 'undefined' && wx && typeof wx.getStorageSync === 'function';
  function readRaw() { return inWx ? (wx.getStorageSync(KEY) || null) : localStorage.getItem(KEY); }
  function writeRaw(text) { if (inWx) wx.setStorageSync(KEY, text); else localStorage.setItem(KEY, text); }
  var Calc = (root && root.Calc) || (typeof require === 'function' ? require('./calc.js') : null);

  function uid(prefix) {
    return (prefix || '') + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function defaultSku(name, priceFen) {
    return {
      id: uid('s_'), name: name, priceFen: priceFen, costMode: 'direct', costFen: 0,
      calc: { meatPerJinFen: 0, bowlsPerJin: 0, noodleFen: 0, seasoningFen: 0, sideFen: 0, packFen: 0 }
    };
  }

  function defaults() {
    var mid = defaultSku('中碗', 1300);
    return {
      version: 1,
      device: uid('d_'),
      settings: {
        products: [{
          id: uid('p_'), name: '福鼎肉片汤', mode: 'sell', unit: '碗',
          // 小碗、大碗的价格是占位，请在“经营中台”改成真实价格
          skus: [defaultSku('小碗', 1000), mid, defaultSku('大碗', 1600)]
        }],
        mainSkuId: mid.id,
        fixed: {
          am: { gasFen: 0, stallFen: 0, miscFen: 0 },
          pm: { gasFen: 0, stallFen: 0, miscFen: 0 }
        },
        equipmentFen: 600000,
        costWindowDays: 14,      // 实测成本看最近几天的账
        goal: { type: 'revenue', revenueFen: 0, bowls: 0 },
        periods: { am: '02:00', noon: '10:30', pm: '16:00' },   // 早市、午市、晚市从几点开始
        places: []               // 出摊地点 [{ id, name, usedTs }]
      },
      records: []
    };
  }

  function load() {
    try { data = JSON.parse(readRaw()); } catch (e) { data = null; }
    if (!data || data.version !== 1) data = defaults();
    upgrade(data);
    return data;
  }

  // 老数据升级：以前的版本没有“单位”，自动补上（主打商品用“碗”，盘点的用“个”，其他用“份”）
  function upgrade(d) {
    var mainPid = null;
    d.settings.products.forEach(function (p) {
      p.skus.forEach(function (s) { if (s.id === d.settings.mainSkuId) mainPid = p.id; });
    });
    d.settings.products.forEach(function (p) {
      if (!p.unit) p.unit = p.id === mainPid ? '碗' : (p.mode === 'stock' ? '个' : '份');
    });
    if (d.settings.costWindowDays === undefined) d.settings.costWindowDays = 14;
    // v14：按时间自动分早市、午市、晚市；出摊地点
    if (!d.settings.periods) d.settings.periods = { am: '02:00', noon: '10:30', pm: '16:00' };
    if (!Array.isArray(d.settings.places)) d.settings.places = [];
    if (!Array.isArray(d.settings.customCats)) d.settings.customCats = [];   // 家里人自己加的分类
    // 第四版起不再用“每次出摊的固定开销”：燃气、摊位费都在首页记采购，自动分摊进单份成本
    if (!d.settings.fixedRemoved) {
      d.settings.fixed = { am: { gasFen: 0, stallFen: 0, miscFen: 0 }, pm: { gasFen: 0, stallFen: 0, miscFen: 0 } };
      d.settings.fixedRemoved = true;
    }
  }

  function save() {
    writeRaw(JSON.stringify(data));
  }

  // ---------- 记账流水 ----------

  function add(rec) {
    rec.id = uid('r_');
    rec.ts = Date.now();
    rec.device = data.device;
    ensureSession(rec);
    data.records.push(rec);
    save();
    return rec;
  }

  // 某天某场第一次记账时，记一条“出摊”记录，把当时的固定开销存下来
  // v14 起：记在某一趟里的（有 trip），不再需要这条“出摊”记录
  function ensureSession(rec) {
    if (!rec.session || rec.type === 'session' || rec.trip || rec.total) return;
    var exists = data.records.some(function (r) {
      return !r.deleted && r.type === 'session' && r.date === rec.date && r.session === rec.session;
    });
    if (exists) return;
    data.records.push({
      id: uid('r_'), ts: Date.now(), device: data.device, type: 'session',
      date: rec.date, session: rec.session,
      fixedFen: Calc.sessionFixedFen(data.settings.fixed[rec.session])
    });
  }

  function remove(id) {
    var r = data.records.find(function (x) { return x.id === id; });
    if (!r) return;
    r.deleted = true;
    r.deletedTs = Date.now();
    cleanupSession(r.date, r.session);
    save();
  }

  /** 删错了点“撤销”：把记录找回来（记下改动时间，合并备份时以它为准） */
  function restore(id) {
    var r = data.records.find(function (x) { return x.id === id; });
    if (!r || !r.deleted) return null;
    r.deleted = false;
    delete r.deletedTs;
    r.changedTs = Date.now();
    ensureSession(r);
    save();
    return r;
  }

  /** 改一条记录（改出摊时间、改时段……）：记下改动时间，几部手机合并时以最后改的为准 */
  function update(id, patch) {
    var r = data.records.find(function (x) { return x.id === id; });
    if (!r) return null;
    Object.keys(patch).forEach(function (k) {
      if (patch[k] === undefined) delete r[k]; else r[k] = patch[k];
    });
    r.changedTs = Date.now();
    save();
    return r;
  }

  /** 出错记录：最多留最近 20 条，跟着备份文件一起导出，方便查问题 */
  function logError(e) {
    try {
      data.errors = (data.errors || []).slice(-19);
      data.errors.push(e);
      save();
    } catch (x) { /* 存不下就算了，不能因为记错误再出错 */ }
  }

  // 如果这一场所有记录都删光了，“出摊”记录也一起作废（免得白算固定开销）
  function cleanupSession(date, session) {
    if (!session) return;
    var hasAny = data.records.some(function (r) {
      return !r.deleted && r.type !== 'session' && r.date === date && r.session === session &&
        (r.type !== 'stock' || r.brought > 0 || r.left > 0);
    });
    if (hasAny) return;
    data.records.forEach(function (r) {
      if (!r.deleted && r.type === 'session' && r.date === date && r.session === session) {
        r.deleted = true; r.deletedTs = Date.now();
      }
    });
  }

  /** 撤销：删掉这一天这一场最近一次的卖货/补记 */
  function undoLast(date, session) {
    for (var i = data.records.length - 1; i >= 0; i--) {
      var r = data.records[i];
      if (!r.deleted && r.date === date && r.session === session && (r.type === 'sale' || r.type === 'extra')) {
        remove(r.id);
        return r;
      }
    }
    return null;
  }

  /** 盘点（茶叶蛋）：同一天同一场同一规格只保留一条，重复填就是修改 */
  function setStock(date, session, info) {
    var r = data.records.find(function (x) {
      return !x.deleted && x.type === 'stock' && x.date === date && x.session === session && x.skuId === info.skuId;
    });
    if (r) {
      r.brought = info.brought; r.left = info.left;
      r.priceFen = info.priceFen; r.costFen = info.costFen; r.ts = Date.now();
      cleanupSession(date, session);
      save();
    } else {
      add(Object.assign({ type: 'stock', date: date, session: session }, info));
    }
  }

  function getStock(date, session, skuId) {
    return data.records.find(function (x) {
      return !x.deleted && x.type === 'stock' && x.date === date && x.session === session && x.skuId === skuId && !x.trip;
    });
  }

  /** v14：茶叶蛋盘点按趟记，同一趟同一规格只留一条 */
  function setTripStock(trip, session, info) {
    var r = getTripStock(trip.id, info.skuId);
    if (r) {
      ['brought', 'left', 'priceFen', 'costFen'].forEach(function (k) { if (info[k] !== undefined) r[k] = info[k]; });
      r.changedTs = Date.now();
      save();
      return r;
    }
    return add(Object.assign({ type: 'stock', date: trip.date, session: session, trip: trip.id }, info));
  }
  function getTripStock(tripId, skuId) {
    return data.records.find(function (x) {
      return !x.deleted && x.type === 'stock' && x.trip === tripId && x.skuId === skuId;
    });
  }

  // ---------- 备份 ----------

  /** 导出：整份数据变成一段文字（JSON） */
  function exportText() {
    return JSON.stringify(data);
  }

  /** 真的发出去/存下来之后，才记下备份时间（取消分享不算） */
  function markBackup() {
    data.lastBackupTs = Date.now();
    save();
  }

  /** 检查一份备份是不是我们的格式 */
  function parseBackup(text) {
    var obj;
    try { obj = JSON.parse(text); } catch (e) { return { error: '这个文件打不开，不是账本的备份文件' }; }
    if (!obj || obj.version !== 1 || !obj.settings || !Array.isArray(obj.records)) {
      return { error: '这个文件不是随摊记（摆摊账本）的备份' };
    }
    var dates = obj.records.filter(function (r) { return r.date && !r.deleted; }).map(function (r) { return r.date; }).sort();
    return { data: obj, count: obj.records.length, first: dates[0] || null, last: dates[dates.length - 1] || null };
  }

  /**
   * 合并两份流水：按编号（id）对齐。
   * 两边都有的同一条，谁“最后改动”得晚就用谁（删除也算一次改动）。
   * 这就是以后几部手机共用数据的基础。
   */
  function mergeRecords(mine, theirs) {
    function stamp(r) { return Math.max(r.ts || 0, r.deletedTs || 0, r.changedTs || 0); }
    var byId = {}, out = [], added = 0, updated = 0;
    mine.forEach(function (r) { byId[r.id] = out.length; out.push(r); });
    theirs.forEach(function (r) {
      if (!r || !r.id) return;
      if (byId[r.id] === undefined) { byId[r.id] = out.length; out.push(r); added++; }
      else if (stamp(r) > stamp(out[byId[r.id]])) { out[byId[r.id]] = r; updated++; }
    });
    out.sort(function (a, b) { return (a.ts || 0) - (b.ts || 0); });
    return { records: out, added: added, updated: updated };
  }

  /** 导入：mode = 'merge' 合并（保留手机里的设置），'replace' 完全换成备份里的 */
  function importBackup(obj, mode) {
    if (mode === 'replace') {
      var device = data.device;
      data = obj;
      data.device = device;          // 这部手机还是这部手机
      upgrade(data);
      save();
      return { added: obj.records.length, updated: 0 };
    }
    var m = mergeRecords(data.records, obj.records);
    data.records = m.records;
    // 别的手机上新加的出摊地点，也加进这部手机的地点列表（同一个编号的不重复加）
    var mine = data.settings.places || (data.settings.places = []);
    ((obj.settings && obj.settings.places) || []).forEach(function (p) {
      if (p && p.id && !mine.some(function (x) { return x.id === p.id; })) mine.push({ id: p.id, name: p.name, usedTs: p.usedTs || 0 });
    });
    // 别的手机上自己加的分类也带过来（同一个编号的不重复加），不然那边记的账在这边显示不出分类名
    var cc = data.settings.customCats || (data.settings.customCats = []);
    ((obj.settings && obj.settings.customCats) || []).forEach(function (c) {
      if (c && c.id && !cc.some(function (x) { return x.id === c.id; })) cc.push(Object.assign({ id: c.id, book: c.book, name: c.name, icon: c.icon, hidden: !!c.hidden }, c.kind ? { kind: c.kind } : {}));
    });
    // 小标签、「这笔没记错」：两边的合在一起
    var subs = data.settings.subs || (data.settings.subs = {}), os = (obj.settings && obj.settings.subs) || {};
    Object.keys(os).forEach(function (k) { if (Array.isArray(os[k])) subs[k] = (subs[k] || []).concat(os[k].filter(function (x) { return typeof x === 'string' && (subs[k] || []).indexOf(x) < 0; })); });
    data.settings.seen = Object.assign({}, (obj.settings && obj.settings.seen) || {}, data.settings.seen || {});
    save();
    return m;
  }

  /** 清空所有记账记录（商品、价格这些设置保留），交给家里人用之前清掉测试数据 */
  function clearRecords() {
    data.records = [];
    data.lastBackupTs = null;
    save();
  }

  var Store = {
    clearRecords: clearRecords,
    exportText: exportText, markBackup: markBackup, parseBackup: parseBackup, mergeRecords: mergeRecords, importBackup: importBackup,
    load: load, save: save, uid: uid, defaultSku: defaultSku,
    get: function () { return data; },
    add: add, update: update, remove: remove, restore: restore, logError: logError, undoLast: undoLast, setStock: setStock, getStock: getStock,
    setTripStock: setTripStock, getTripStock: getTripStock
  };
  if (root) root.Store = Store;
  if (typeof module !== 'undefined' && module.exports) module.exports.Store = Store;
})(typeof window !== 'undefined' && window.document ? window : (typeof module !== 'undefined' ? module.exports : this));
