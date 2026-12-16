// 店铺页：货架（商品、规格、价格）、早午晚市的时间、出摊地点、开张投入、备份
var B = require('../../lib/biz.js');
var backup = require('../../lib/backup.js');
var C = B.C, S = B.S;
var VERSION = '1.0.0';
var bus = require('../../lib/bus.js');
var PER_ROWS = [['am', '早市从'], ['noon', '午市从'], ['pm', '晚市从']];

function yuanInput(fen) { return fen ? C.fmt(fen) : ''; }

Component({
  behaviors: [require('../../lib/ui.js')],
  data: { prods: [], open: '', canDelProd: false, pers: [], places: [], equip: '', bk: null, version: VERSION, errs: 0, newPlace: '' },
  methods: {
    onLoad: function () { this.openId = ''; },
    onHide: function () { this.fillNames(); },
    onShow: function () {
      this.selectTab(4);
      if (bus.addProd) { bus.addProd = false; this.onPAdd(); this.scrollToOpen(); }
      else this.refresh();
      this.takeBusToast();
    },
    scrollToOpen: function () { if (this.openId) wx.pageScrollTo({ selector: '#p-' + this.openId, duration: 200 }); },

    refresh: function () {
      var st = B.st(), ci = B.costInfo(), P = st.periods || C.DEFAULT_PERIODS, d = S.get(), days = B.daysSinceBackup();
      this.setData({
        open: this.openId, focus: !!this.focusName, canDelProd: true,
        prods: st.products.map(function (p, pi) {
          var unit = p.mode === 'stock' ? (p.unit || '个') : (p.unit || '份');
          return {
            id: p.id, pi: pi, name: p.name, title: p.name || '新商品', unitRaw: p.unit || '', unit: unit, mode: p.mode, icon: B.icon(B.forProduct(p.name)),
            sum: p.mode === 'stock'
              ? '收摊盘点 · ' + p.skus.map(function (s) { return B.yuan(s.priceFen) + '/' + unit; }).join('、')
              : p.skus.map(function (s) { return (s.name && s.name !== '默认' ? s.name + ' ' : '') + B.yuan(s.priceFen); }).join(' · '),
            skus: p.skus.map(function (s, si) {
              return { id: s.id, si: si, name: s.name || '', price: yuanInput(s.priceFen), main: st.mainSkuId === s.id,
                cost: ci.known[s.id] ? B.yuan(ci.bySku[s.id]) : '', costTip: ci.known[s.id] ? (ci.enough ? '' : B.TIP_SHORT) : B.TIP_NODATA };
            }),
            many: p.skus.length > 1
          };
        }),
        pers: PER_ROWS.map(function (r) { return { k: r[0], name: r[1], icon: B.icon(B.PERIOD_ICON[r[0]]), v: P[r[0]] }; }),
        places: B.placesSorted().map(function (p) { return { id: p.id, name: p.name }; }),
        equip: yuanInput(st.equipmentFen),
        bk: { last: days === null ? '还没备份过' : days === 0 ? '今天' : days + ' 天前', warn: B.needBackup(),
          when: d.lastBackupTs ? B.dateLabel(C.localDate(d.lastBackupTs)) + ' ' + B.hhmm(d.lastBackupTs) : '' },
        errs: (d.errors || []).length
      });
    },
    prod: function (e) { return B.st().products[Number(e.currentTarget.dataset.p)]; },

    // ----- 货架：打字时只改数据，不重画（不然光标会跳） -----
    onToggle: function (e) { var id = e.currentTarget.dataset.id; this.openId = this.openId === id ? '' : id; this.refresh(); },
    onPName: function (e) { var p = this.prod(e); p.name = e.detail.value.trim(); S.save(); },
    // 名字没填就离开：叫它“新商品”，免得首页出现没名字的按钮
    fillNames: function () { var n = 0; B.st().products.forEach(function (p) { if (!p.name) { p.name = '新商品'; n++; } }); if (n) S.save(); },
    onPUnit: function (e) { var p = this.prod(e); p.unit = e.detail.value.trim() || '份'; S.save(); },
    onSName: function (e) { var s = this.prod(e).skus[Number(e.currentTarget.dataset.s)]; s.name = e.detail.value.trim(); S.save(); },
    onSPrice: function (e) {
      var s = this.prod(e).skus[Number(e.currentTarget.dataset.s)], fen = C.toFen(e.detail.value);
      if (isNaN(fen) || fen < 0) return;
      s.priceFen = fen; S.save();
    },
    onBlur: function () { this.fillNames(); this.refresh(); },
    onMode: function (e) {
      var p = this.prod(e); p.mode = e.currentTarget.dataset.v;
      if (p.mode === 'stock' && p.skus.length === 1 && !p.skus[0].name) p.skus[0].name = '默认';
      this.after();
    },
    onMain: function (e) { B.st().mainSkuId = this.prod(e).skus[Number(e.currentTarget.dataset.s)].id; this.after(); },
    onSAdd: function (e) { this.prod(e).skus.push(S.defaultSku('', 0)); this.after(); },
    onSDel: function (e) {
      var p = this.prod(e), si = Number(e.currentTarget.dataset.s), s = p.skus[si], self = this;
      wx.showModal({ title: '删除规格「' + (s.name || '未命名') + '」？', content: '以前记过的账不受影响。', confirmText: '删除', confirmColor: '#c8302a',
        success: function (m) { if (m.confirm) { p.skus.splice(si, 1); self.after(); } } });
    },
    onPAdd: function () {
      var np = { id: S.uid('p_'), name: '', mode: 'sell', unit: '份', skus: [S.defaultSku('默认', 0)] };
      B.st().products.push(np); this.openId = np.id; this.focusName = true; this.after(); this.focusName = false;
    },
    onPDel: function (e) {
      var pi = Number(e.currentTarget.dataset.p), p = B.st().products[pi], self = this;
      wx.showModal({ title: '删除商品「' + p.name + '」？', content: '以前记过的账不受影响。', confirmText: '删除', confirmColor: '#c8302a',
        success: function (m) { if (m.confirm) { B.st().products.splice(pi, 1); self.after(); } } });
    },
    after: function () { B.fixMainSku(); S.save(); this.refresh(); },

    // ----- 早市、午市、晚市从几点开始 -----
    onPer: function (e) {
      var k = e.currentTarget.dataset.k, P = Object.assign({}, B.st().periods || C.DEFAULT_PERIODS);
      P[k] = e.detail.value;
      if (!C.validPeriods(P)) { this.say('要按 早市 → 午市 → 晚市 的顺序，从早到晚'); this.refresh(); return; }
      B.st().periods = P; S.save(); this.refresh(); this.toast('时段已保存');
    },

    // ----- 出摊地点 -----
    onPlName: function (e) {
      var id = e.currentTarget.dataset.id, v = e.detail.value.trim();
      if (!v) { this.refresh(); return; }
      if (B.renamePlace(id, v)) this.toast('地点名字已改');
    },
    onPlDel: function (e) {
      var id = e.currentTarget.dataset.id, p = B.placeById(id), self = this; if (!p) return;
      wx.showModal({ title: '删除地点「' + p.name + '」？', content: '以前在这里出摊的记录还在，名字保留。', confirmText: '删除', confirmColor: '#c8302a',
        success: function (m) { if (m.confirm) { B.deletePlace(id); self.refresh(); self.toast('已删除'); } } });
    },
    onPlMerge: function (e) {
      var id = e.currentTarget.dataset.id, from = B.placeById(id); if (!from) return;
      this.openSheet({ kind: 'merge', id: id, name: from.name,
        others: B.placesSorted().filter(function (p) { return p.id !== id; }).map(function (p) { return { id: p.id, name: p.name }; }) });
    },
    onMergeTo: function (e) {
      var sh = this.data.sheet, to = B.placeById(e.currentTarget.dataset.id), self = this; if (!to) return;
      wx.showModal({ title: '把「' + sh.name + '」合并到「' + to.name + '」？', content: '以前在「' + sh.name + '」的记录都算到「' + to.name + '」。', confirmText: '合并', confirmColor: '#c8302a',
        success: function (m) {
          if (!m.confirm) return;
          var n = B.mergePlace(sh.id, to.id);
          self.closeSheet(); self.refresh();
          self.toast('合并好了' + (n ? '：' + n + ' 趟算到「' + to.name + '」' : ''), 3000);
        } });
    },
    onNewPlace: function (e) { this.setData({ newPlace: e.detail.value }); },
    onPlAdd: function () {
      var p = B.addPlace(this.data.newPlace);
      if (!p) { this.say('写一下地点的名字'); return; }
      this.setData({ newPlace: '' }); this.refresh(); this.toast('加好了：' + p.name);
    },

    // ----- 开张投入 -----
    onEquip: function (e) {
      var fen = C.toFen(e.detail.value);
      if (isNaN(fen) || fen < 0) return;
      B.st().equipmentFen = fen; S.save();
    },

    // ----- 备份 -----
    onBackup: function () { var self = this; backup.save(function () { self.refresh(); }); },
    onRestore: function () { var self = this; backup.restore(function () { self.refresh(); }); },
    onClear: function () {
      var self = this;
      wx.showModal({ title: '清空所有记账记录？', content: '商品、价格、目标这些设置会保留。建议先点「存一份」备份。', confirmText: '清空', confirmColor: '#c8302a',
        success: function (m) {
          if (!m.confirm) return;
          wx.showModal({ title: '再确认一次', content: '清空后不能恢复（除非有备份）。', confirmText: '确定清空', confirmColor: '#c8302a',
            success: function (m2) { if (m2.confirm) { S.clearRecords(); self.refresh(); self.toast('已清空，可以重新开始记账了', 3000); } } });
        } });
    }
  }
});
