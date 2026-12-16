// 出摊相关的弹出面板，今日页和账本页都用：改某一趟（时间、地点）、没出摊（原因）
// 用的页面要有 refresh()
var B = require('./biz.js');
var C = B.C, S = B.S;

module.exports = Behavior({
  methods: {
    placeChips: function () { return B.placesSorted().map(function (p) { return { id: p.id, name: p.name }; }); },
    onSheetTime: function (e) { var o = {}; o[e.currentTarget.dataset.k] = e.detail.value; this.setData(o); },
    onPickPlace: function (e) {
      var id = e.currentTarget.dataset.id;
      if (id === '__new') { this.setData({ 'sheet.adding': true }); return; }
      this.setData({ 'sheet.place': id });
    },
    onAddPlace: function () {
      var p = B.addPlace(this.data.sheet.newName);
      if (!p) { this.say('写一下地点的名字'); return; }
      this.setData({ 'sheet.place': p.id, 'sheet.places': this.placeChips(), 'sheet.adding': false, 'sheet.newName': '' });
    },
    /** 改某一趟：出摊、收摊时间和地点 */
    onTripRow: function (e) { this.openTrip(e.currentTarget.dataset.id); },
    openTrip: function (id) {
      var t = B.byId(id); if (!t || t.deleted) return;
      this.openSheet({
        kind: 'trip', id: id, title: '第 ' + B.tripNo(t) + ' 趟 · ' + B.dateLabel(t.date),
        start: B.hhmm(t.startTs), end: t.endTs ? B.hhmm(t.endTs) : '', open: !t.endTs,
        place: t.placeId && B.placeById(t.placeId) ? t.placeId : '', places: this.placeChips(), adding: false, newName: '',
        canDel: !B.tripHasRecs(id)
      });
    },
    onTripSave: function () {
      var sh = this.data.sheet;
      var r = B.saveTrip(sh.id, { start: sh.start, end: sh.open ? '' : sh.end, place: sh.place });
      if (r.error) { this.say(r.error); return; }
      this.closeSheet(); this.refresh();
      if (r.changed) this.toast('改好了');
    },
    onTripDel: function () {
      var id = this.data.sheet.id, self = this;
      S.remove(id); this.closeSheet(); this.refresh();
      this.toast('已删除这一趟', 5000, { label: '撤销', fn: function () { S.restore(id); self.refresh(); } });
    },
    // ----- 今天不出摊 -----
    openRest: function (date) {
      if (B.worked(date)) { this.say('这天已经出过摊了'); return; }
      this.openSheet({
        kind: 'rest', date: date, other: false, note: '', title: date === B.today() ? '今天不出摊' : B.dateLabel(date) + ' 没出摊',
        reasons: C.REST_REASONS.map(function (r) { return { id: r[0], name: r[1], icon: B.icon(B.REST_ICON[r[0]]) }; })
      });
    },
    onRestPick: function (e) {
      var id = e.currentTarget.dataset.id;
      if (id === 'other') { this.setData({ 'sheet.other': true }); return; }
      this.saveRest(id, '');
    },
    onRestOther: function () { this.saveRest('other', (this.data.sheet.note || '').trim()); },
    saveRest: function (reason, note) {
      var rec = B.setRest(this.data.sheet.date, reason, note);
      this.closeSheet(); this.refresh();
      this.toast((rec.date === B.today() ? '好的，今天休息：' : '记好了：' + B.dateLabel(rec.date) + ' 没出摊，') + B.restText(rec));
    },
    doUnrest: function (date) {
      var gone = B.unrest(date), self = this;
      if (!gone.length) return;
      this.refresh();
      this.toast('已撤销“没出摊”', 5000, { label: '恢复', fn: function () { gone.forEach(function (id) { S.restore(id); }); self.refresh(); } });
    }
  }
});
