// 存一份备份：做成文件，发到微信聊天里（发给「文件传输助手」最方便）；从聊天里挑备份文件恢复
var B = require('./biz.js');
var S = B.S;

function save(done) {
  var fs = wx.getFileSystemManager();
  var name = '随摊记备份-' + B.today() + '.json', path = wx.env.USER_DATA_PATH + '/' + name;
  try { fs.writeFileSync(path, S.exportText(), 'utf8'); }
  catch (e) { wx.showToast({ title: '存不下来，手机空间不够？', icon: 'none' }); return; }
  wx.shareFileMessage({
    filePath: path, fileName: name,
    success: function () { S.markBackup(); wx.showToast({ title: '已存好一份', icon: 'success' }); if (done) done(); },
    fail: function (e) { if (!/cancel/.test((e && e.errMsg) || '')) wx.showToast({ title: '没发出去，再试一次', icon: 'none' }); }
  });
}

function restore(done) {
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
        content: '「合并」：手机里的账留着，备份里多出来的加进来，重复的不会多算（推荐）。\n「换成备份」：手机里现在的账和设置全换成备份里的。',
        confirmText: '合并', confirmColor: '#c8302a', cancelText: '换成备份',
        success: function (m) {
          if (m.confirm) { var x = S.importBackup(r.data, 'merge'); wx.showToast({ title: '新增 ' + x.added + ' 条，更新 ' + x.updated + ' 条', icon: 'none' }); if (done) done(); }
          else if (m.cancel) {
            wx.showModal({
              title: '确定换成备份？', content: '手机里现在的账会被备份里的替换掉，换了就回不去了。',
              confirmText: '换', confirmColor: '#c8302a', cancelText: '不换了',
              success: function (m2) { if (m2.confirm) { S.importBackup(r.data, 'replace'); wx.showToast({ title: '已换成备份', icon: 'success' }); if (done) done(); } }
            });
          }
        }
      });
    }
  });
}

module.exports = { save: save, restore: restore };
