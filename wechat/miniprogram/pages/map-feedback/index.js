const developerContacts = require('./developer-contacts');

Page({
  data: { campusName: '', place: '', developerContacts },

  copyPlace(){
    if(this.data.place)wx.setClipboardData({data:this.data.campusName+' · '+this.data.place});
  },
  onLoad({ campus, id } = {}) {
    if (campus === 'east' || campus === 'west') {
      const b=id&&require('../../lib/data').buildings.find(item=>item.id===id&&item.campus===campus);
      this.setData({ place:b?b.name+' · '+b.id:'', campusName: campus === 'east' ? '龙湖东校区' : '龙湖西校区' });
    }
  }
});
