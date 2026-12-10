const fileName = '校园3D网页版.zip';

Page({
  data: { fileName, saveToDisk: false, canExport: false, ready: false, busy: true, note: '' },

  onLoad() {
    const platform = (wx.getDeviceInfo?.() ?? wx.getSystemInfoSync?.())?.platform;
    this.simulator = platform === 'devtools';
    const desktop = platform === 'windows' || platform === 'mac';
    const saveToDisk = desktop && typeof wx.saveFileToDisk === 'function';
    this.exportFile = saveToDisk ? wx.saveFileToDisk : wx.shareFileMessage;
    this.filePath = wx.env?.USER_DATA_PATH && wx.env.USER_DATA_PATH + '/' + fileName;
    const canExport = typeof this.exportFile === 'function'
      && typeof wx.getFileSystemManager === 'function' && Boolean(this.filePath);
    this.setData({ saveToDisk, canExport, busy: canExport, note: canExport ? '' : '请在手机或电脑微信中导出文件。' });
    if (canExport) this.prepareArchive();
  },

  onUnload() {
    this.closed = true;
  },

  prepareArchive() {
    this.setData({ busy: true, note: '' });
    wx.getFileSystemManager().writeFile({
      filePath: this.filePath,
      data: require('../../lib/web-archive'),
      encoding: 'base64',
      success: () => {
        if (!this.closed) this.setData({ ready: true, busy: false });
      },
      fail: error => {
        console.warn('Cannot prepare the offline web archive', error);
        if (!this.closed) this.setData({ ready: false, busy: false, note: '未能生成 ZIP，可点下方按钮重试。' });
      }
    });
  },

  exportWeb() {
    const { canExport, ready, busy, saveToDisk } = this.data;
    if (!canExport || busy) return;
    if (!ready) {
      this.prepareArchive();
      return;
    }
    const finish = note => {
      if (!this.closed) this.setData({ busy: false, note });
    };
    this.setData({ busy: true, note: '' });
    // 微信要求发送接口直接由用户点击触发。ZIP 已在进入页面时写好。
    this.exportFile.call(wx, {
      filePath: this.filePath,
      ...(saveToDisk ? {} : { fileName }),
      success: () => finish(saveToDisk ? '文件已保存。' : '文件已发送。'),
      fail: error => {
        const message = error?.errMsg || '';
        if (/cancel/i.test(message)) {
          finish('');
          return;
        }
        console.warn('Cannot export the offline web archive', error);
        finish(this.simulator
          ? 'ZIP 已在模拟器生成。转发到聊天请使用手机微信。'
          : '微信未能导出文件，请重试。');
      }
    });
  }
});
