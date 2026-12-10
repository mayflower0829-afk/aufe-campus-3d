const developerContacts = require('./developer-contacts');

Page({
  data: { campusName: '', developerContacts },

  onLoad({ campus } = {}) {
    if (campus === 'east' || campus === 'west') {
      this.setData({ campusName: campus === 'east' ? '龙湖东校区' : '龙湖西校区' });
    }
  }
});
