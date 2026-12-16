// 店铺页（第一版）：改单价；存一份备份、从备份恢复（也是把网页版的账搬进小程序的办法）
var B = require('../../lib/biz.js');
var C = B.C, S = B.S;
var VERSION = 'mp1';

Component({
  data: { prods: [], lastBackup: '', count: 0, version: VERSION },
  methods: {
    onShow: function () { this.refresh(); },
    refresh: function () {
      var st = B.st(), d = S.get();
      this.setData({
        prods: st.products.filter(function (p) { return p.skus.length; }).map(function (p) {
          return { id: p.id, name: p.name, unit: p.unit || '份', skus: p.skus.map(function (s) {
            return { id: s.id, name: s.name && s.name !== '默认' ? s.name : p.name, price: s.priceFen ? C.fmt(s.priceFen) : '' };
          }) };
        }),
        lastBackup: d.lastBackupTs ? B.dateLabel(C.localDate(d.lastBackupTs)) + ' ' + B.hhmm(d.lastBackupTs) : '',
        count: d.records.filter(function (r) { return !r.deleted && r.type !== 'session'; }).length
      });
      this.vals = {};
    },
    onPrice: function (e) { (this.vals || (this.vals = {}))[e.currentTarget.dataset.sku] = e.detail.value; },
    onSavePrices: function () {
      var st = B.st(), vals = this.vals || {}, bad = null, changed = 0;
      Object.keys(vals).forEach(function (id) {
        var fen = C.toFen(vals[id]);
        if (bad === null && (isNaN(fen) || fen <= 0)) bad = id;
      });
      if (bad) { wx.showToast({ title: '价格要大于 0', icon: 'none' }); return; }
      st.products.forEach(function (p) { p.skus.forEach(function (s) {
        if (vals[s.id] === undefined) return;
        var fen = C.toFen(vals[s.id]);
        if (fen !== s.priceFen) { s.priceFen = fen; changed++; }
      }); });
      S.save();
      wx.showToast({ title: changed ? '单价已保存' : '价格没有变', icon: changed ? 'success' : 'none' });
      this.refresh();
    },

    // ---------- 存一份：做成文件，发到微信聊天里（发给「文件传输助手」最方便） ----------
    onBackup: function () {
      var self = this, fs = wx.getFileSystemManager();
      var name = '随摊记备份-' + B.today() + '.json', path = wx.env.USER_DATA_PATH + '/' + name;
      try { fs.writeFileSync(path, S.exportText(), 'utf8'); }
      catch (e) { wx.showToast({ title: '存不下来，手机空间不够？', icon: 'none' }); return; }
      wx.shareFileMessage({
        filePath: path, fileName: name,
        success: function () { S.markBackup(); self.refresh(); wx.showToast({ title: '已存好一份', icon: 'success' }); },
        fail: function (e) { if (!/cancel/.test((e && e.errMsg) || '')) wx.showToast({ title: '没发出去，再试一次', icon: 'none' }); }
      });
    },

    // ---------- 从备份恢复：在微信聊天里挑那个备份文件 ----------
    onRestore: function () {
      var self = this;
      wx.chooseMessageFile({
        count: 1, type: 'file', extension: ['json', 'txt'],
        success: function (res) {
          var f = res.tempFiles[0], text;
          try { text = wx.getFileSystemManager().readFileSync(f.path, 'utf8'); }
          catch (e) { wx.showToast({ title: '这个文件打不开', icon: 'none' }); return; }
          var r = S.parseBackup(text);
          if (r.error) { wx.showModal({ title: '用不了', content: r.error, showCancel: false, confirmColor: '#c8302a' }); return; }
          var span = r.first ? '（' + r.first + ' 到 ' + r.last + '）' : '';
          wx.showModal({
            title: '找到 ' + r.count + ' 条账' + span,
            content: '「合并」：手机里的账留着，备份里多出来的加进来（推荐）。\n「换成备份」：手机里现在的账全换成备份里的。',
            confirmText: '合并', confirmColor: '#c8302a', cancelText: '换成备份',
            success: function (m) {
              if (m.confirm) { var x = S.importBackup(r.data, 'merge'); self.refresh(); wx.showToast({ title: '加进来 ' + x.added + ' 条', icon: 'none' }); }
              else if (m.cancel) self.confirmReplace(r.data);
            }
          });
        }
      });
    },
    confirmReplace: function (data) {
      var self = this;
      wx.showModal({
        title: '确定换成备份？', content: '手机里现在的账会被备份里的替换掉，换了就回不去了。',
        confirmText: '换', confirmColor: '#c8302a', cancelText: '不换了',
        success: function (m) { if (m.confirm) { S.importBackup(data, 'replace'); self.refresh(); wx.showToast({ title: '已换成备份', icon: 'success' }); } }
      });
    }
  }
});
