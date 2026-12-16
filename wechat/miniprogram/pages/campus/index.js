const data=require('../../lib/data');
const {pinyinKey}=require('../../lib/pinyin');
const {createDemoMarker}=require('../../lib/route-demo-marker');
const {createDemoController}=require('../../lib/route-demo-controller');
const routing=require('../../lib/routes');
const {classifyRouteStart}=require('../../lib/route-start');
const CampusView=require('../../lib/view');
const byId=new Map(data.buildings.map(b=>[b.id,b]));
const ROTATION_THRESHOLD=.055;
// 展开态先给分类入口：常用类型直接点，其余靠搜索
const CAT_GROUPS=[
  {k:'',label:'全部'},
  {k:'saved',label:'收藏'},
  {k:'教学楼',label:'教学楼'},
  {k:'宿舍',label:'宿舍'},
  {k:'食堂',label:'食堂'},
  {k:'图书馆',label:'图书馆'},
  {k:'体育',label:'体育场馆',cats:['体育馆','田径场','篮球场','排球场','羽毛球场','网球场','足球场','草坪']},
  {k:'景观',label:'景观',cats:['公园','湖','广场','雕塑']}
];
const ROUTE_PRESETS={
  west:[
    {label:'东门→通慧楼',from:'W49',to:'W03'},
    {label:'东门→图书馆',from:'W49',to:'W01'},
    {label:'南门→致远楼',from:'W48',to:'W05'},
    {label:'南门→体育馆',from:'W48',to:'W10'}
  ],
  east:[
    {label:'东门→图书馆',from:'E51',to:'E01'},
    {label:'东门→北苑食堂',from:'E51',to:'E16'},
    {label:'西门→明德楼',from:'E52',to:'E02'},
    {label:'西门→图书馆',from:'E52',to:'E01'},
    {label:'南门→求真楼',from:'E53',to:'E20'},
    {label:'北苑→弘德楼',from:'E87',to:'E86'}
  ]
};
function inGroup(b,g){return !g.k||(g.cats?g.cats.includes(b.cat):b.cat===g.k);}

const pinCache=new Map();
function pinyinOf(b){
  let v=pinCache.get(b.name);
  if(v)return v;
  v=pinyinKey(b.name);
  pinCache.set(b.name,v);
  return v;
}
function matchScore(b,q){
  const name=key(b.name),id=key(b.id);
  if(name===q||id===q)return 0;
  if(name.startsWith(q)||id.startsWith(q))return 1;
  // 拼音检索：只对 2 位以上的字母/数字查询生效（tsg / tonghui / thl101 拆出的 thl）
  const pin=q.length>1&&/^[a-z0-9]+$/.test(q)?pinyinOf(b):null;
  if(pin&&(pin.full===q||pin.abbr===q))return 0;
  if(pin&&(pin.full.startsWith(q)||pin.abbr.startsWith(q)))return 1;
  if(name.includes(q)||(b.tags||[]).some(tag=>key(tag).includes(q)))return 2;
  if(pin&&(pin.full.includes(q)||pin.abbr.includes(q)))return 2;
  return 3;
}
function key(text){return String(text||'').toLowerCase().replace(/[\s、，,（）()·-]/g,'');}
// 常见旧称/错写（按数据简介与导览牌核对）：只做整词替换，避免误伤别的楼名
const PLACE_ALIASES=[['通惠楼','通慧楼'],['老图书馆','图书馆老馆'],['新图书馆','图书馆新馆'],['实验楼','笃行楼'],['西2门','西门（北侧门）']];
function placeQuery(query){
  let text=String(query||'').normalize('NFKC').trim();
  for(const [from,to] of PLACE_ALIASES)if(text.includes(from))text=text.split(from).join(to);
  // 只输入校区名（东校区/龙湖西校区）也认：当作「列出该校区全部地点」。
  // 整词匹配放前面：否则 "东校区" 会被上面那条前缀式子截成 "东校" + 搜索词 "区"。
  const scope=text.match(/^(?:龙湖)?([东西])校区$/)||text.match(/^(?:龙湖)?([东西])校区?[、:\s·-]*(?=\S)/);
  const name=scope?text.slice(scope[0].length):text;
  const room=name.match(/^(.+?)[\s·:]*(?:教室\s*)?([a-z]?\d{3,4})\s*(?:教室|室)?$/i);
  // 拼音首字母+门牌（thl101）会被拆成"th"+"l101"：字母打头的门牌再给一个"楼名带上这个字母"的备选拆法
  const alt=room&&/^[a-z]\d/i.test(room[2])?{building:key(room[1]+room[2][0]),room:room[2].slice(1)}:null;
  return {
    q:key(name),campus:scope?(scope[1]==='东'?'east':'west'):'',
    building:room?key(room[1]):'',room:room?room[2].toUpperCase():'',alt
  };
}
function matchPlace(b,query){
  if(query.campus&&b.campus!==query.campus)return {rank:3,room:''};
  const rank=matchScore(b,query.q);
  if(rank<3||!query.room||b.cat!=='教学楼')return {rank,room:''};
  const name=key(b.name),pin=pinyinOf(b);
  const hit=q=>!!q&&(name===q||name.replace(/楼$/,'')===q||pin.abbr===q||pin.full===q||pin.full.replace(/lou$/,'')===q);
  if(hit(query.building))return {rank:2,room:query.room};
  if(query.alt&&hit(query.alt.building))return {rank:2,room:query.alt.room};
  return {rank:3,room:''};
}
function places(id){return data.buildings.filter(b=>b.campus===id).sort((a,b)=>a.name.localeCompare(b.name,'zh'));}
function gesture(touches,rect){
  const [first,second]=Array.from(touches).sort((a,b)=>(a.identifier??0)-(b.identifier??0));
  const position=t=>({x:t.x??(t.clientX-rect.left),y:t.y??(t.clientY-rect.top)});
  const a=position(first);
  if(!second)return {...a,span:0,angle:0,count:1};
  const b=position(second);
  return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,span:Math.hypot(a.x-b.x,a.y-b.y),angle:Math.atan2(b.y-a.y,b.x-a.x),count:2};
}
// Match the breakpoint used by the lateral dock in campus WXSS.
function isLandscapeWindow(size) {
  const width = Number(size?.windowWidth), height = Number(size?.windowHeight);
  return width >= 540 && height > 0 && width > height;
}
Page({
  data:{campus:'west',mode:'map',demoSpeed:1,demoState:'',demoLabel:'',demoHint:'',playing:false,night:false,dockMini:false,sheetHint:'',dragHint:'',dragging:false,dockHeight:176,autoHeight:false,gestureTip:"",recent:[],searchHistory:[],routePresets:ROUTE_PRESETS.west,status:'正在绘制校园…',query:'',results:[],searchTotal:0,routeTotal:0,allCampuses:false,listAnchor:'finder-top-a',catGroups:CAT_GROUPS,catFilter:'',options:[],origin:0,end:0,selected:null,turns:[],step:0,summary:'',hint:'',pickSide:'',routeSide:'',routeQuery:'',routeMatches:[],editRoute:false,expanded:false,finderFocus:false,labelsOn:true,viewOpen:false,viewMode:'home',orbit:0,orbitDir:1,viewPresets:[{k:'home',label:'全景'},{k:'angle',label:'45°'},{k:'top',label:'俯视'},{k:'ground',label:'贴地'}]},
  onLoad(options){
    this.landscape = isLandscapeWindow(wx.getWindowInfo?.() || wx.getSystemInfoSync?.());
    this.loadRecent();
    this.searchHistory=[];
    try{
      const hist=wx.getStorageSync('campus3d.searchHistory');
      if(Array.isArray(hist))this.searchHistory=hist.filter(x=>typeof x==='string'&&x.trim()).slice(0,6);
    }catch(err){}
    this.setData({searchHistory:this.searchHistory});
    this.savedPlaces=new Set();
    try{
      const ids=wx.getStorageSync('campus3d.saved');
      if(Array.isArray(ids))this.savedPlaces=new Set(ids.filter(id=>byId.has(id)));
    }catch(err){console.warn('无法读取本机收藏');}
    // 从分享链接进来：记住目标建筑，等画布建好后自动定位
    if(options&&options.id)this.pendingShareId=options.id;
    // 路线分享：?from=&to=，等校区就绪后直接还原并规划这条路线
    if(options&&options.from&&options.to)this.pendingShareRoute={from:String(options.from),to:String(options.to)};
    // 记住上次的校区/夜景/视角/标签状态，下次进入直接恢复，不必每次重头开始
    let saved={};
    try{saved=wx.getStorageSync('campusViewState')||{};}catch(e){}
    this.savedView=saved;
    const campus=saved.campus==='east'?'east':'west';
    this.prepare(campus);
    if(saved.labelsOn===false||saved.night)this.setData({labelsOn:saved.labelsOn!==false,night:!!saved.night});
    if(saved.viewMode&&saved.viewMode!=='home')this.pendingViewMode=saved.viewMode;
    // 环游方向是偏好，不随退出丢失（1 = 逆时针，-1 = 顺时针）
    if(saved.orbitDir===-1)this.setData({orbitDir:-1});
    this.showGestureTip();
    // 低端机同时缓存两个校区容易触发内存警告，这里兜住：释放缓存 + 降分辨率
    this.memHandler=()=>this.handleMemoryWarning();
    if(wx.onMemoryWarning)wx.onMemoryWarning(this.memHandler);
  },
  saveViewState(){
    try{
      wx.setStorageSync('campusViewState',{
        campus:this.data.campus, night:this.data.night,
        labelsOn:this.data.labelsOn, viewMode:this.beforeCruiseMode??this.data.viewMode,
        orbitDir:this.data.orbitDir,
        ts:Date.now()
      });
    }catch(e){}
  },
  // 最近浏览：本地记住最近 4 个地点，收起态可直接回看
  loadRecent(){
    try{
      const ids=(wx.getStorageSync('campus3d.recent')||[]).filter(id=>byId.has(id)).slice(0,4);
      this.recentIds=ids;
      this.setData({recent:ids.map(id=>({id,name:byId.get(id).name}))});
    }catch(err){this.recentIds=[];this.setData({recent:[]});}
  },
  // 最近浏览管理：长按删单条、按钮清空，结果立即落盘
  persistRecent(){
    try{wx.setStorageSync('campus3d.recent',this.recentIds);}catch(err){}
    this.setData({recent:this.recentIds.map(x=>({id:x,name:byId.get(x).name}))});
  },
  removeRecent(e){
    const id=e.currentTarget.dataset.id;if(!id)return;
    this.recentIds=(this.recentIds||[]).filter(x=>x!==id);
    this.persistRecent();
    wx.vibrateShort?.({type:'light'});
  },
  clearRecent(){
    if(!this.recentIds||!this.recentIds.length)return;
    // 清空不可撤销：先让用户确认，取消时不动列表
    const clear=()=>{this.recentIds=[];this.persistRecent();wx.vibrateShort?.({type:'light'});};
    if(wx.showModal)wx.showModal({title:'清空最近浏览',content:'最近浏览记录会全部清除，确定吗？',confirmText:'清空',confirmColor:'#d0161b',cancelText:'取消',success:res=>{if(res&&res.confirm)clear();}});
    else clear();
  },
  recordRecent(id){
    const place=byId.get(id);if(!place)return;
    const ids=(this.recentIds||[]).filter(x=>x!==id);ids.unshift(id);
    this.recentIds=ids.slice(0,4);
    try{wx.setStorageSync('campus3d.recent',this.recentIds);}catch(err){}
    this.setData({recent:this.recentIds.map(x=>({id:x,name:byId.get(x).name}))},()=>{
      if(this.collapsed())this.measureStage();
    });
  },
  recentTap(e){
    const id=e.currentTarget.dataset.id;
    if(id)this.select(id);
  },
  // 搜索历史：搜索并选中结果时记下关键词，最多 6 条、最近的在前、自动去重
  recordSearch(q){
    const text=String(q||'').trim();
    if(!text)return;
    const list=[text,...(this.searchHistory||[]).filter(x=>x!==text)].slice(0,6);
    this.searchHistory=list;
    try{wx.setStorageSync('campus3d.searchHistory',list);}catch(err){}
    if(!this.closed)this.setData({searchHistory:list});
  },
  searchHistoryTap(e){
    const q=e.currentTarget.dataset.q;
    if(q==null||q==='')return;
    this.search(q);
  },
  clearSearchHistory(){
    if(!this.searchHistory||!this.searchHistory.length)return;
    const clear=()=>{this.searchHistory=[];try{wx.setStorageSync('campus3d.searchHistory',[]);}catch(err){}this.setData({searchHistory:[]});};
    if(wx.showModal)wx.showModal({title:'清空搜索历史',content:'最近搜索记录会全部清除，确定吗？',confirmText:'清空',confirmColor:'#d0161b',cancelText:'取消',success:res=>{if(res&&res.confirm)clear();}});
    else clear();
  },
  // 首次使用给一次手势提示，之后不再打扰
  showGestureTip(){
    try{
      if(wx.getStorageSync('campus3d.seenTip'))return;
      this.setData({gestureTip:'单指拖动 · 双指缩放或转动 · 双指上下拖动改视角 · 双击空白回全景'});
    }catch(err){}
  },
  dismissGestureTip(){
    if(!this.data.gestureTip)return;
    this.setData({gestureTip:""});
    try{wx.setStorageSync('campus3d.seenTip',1);}catch(err){}
  },
  onReady(){
    const startup=this.startupToken={};
    this.createSelectorQuery().select('#campus').fields({node:true,size:true,rect:true}).exec(rows=>{
      if(this.closed||this.startupToken!==startup||this.view)return;
      try{
        const box=rows[0];
        this.canvasRect=box;
        const dpr=wx.getWindowInfo?wx.getWindowInfo().pixelRatio:wx.getSystemInfoSync().pixelRatio;
        this.view=new CampusView(box.node,box.width,box.height,dpr);
        this.view.labelsOn=this.data.labelsOn!==false;
        if(this.data.night)this.view.setNight(true);
        // 视角档位等模型就绪后再落到镜头上：此刻 view.campus 还没设，setView 会直接返回
        if(this.pendingViewMode){this.setData({viewMode:this.pendingViewMode});this.pendingViewMode=null;}
        this.stageW=Math.round(box.width);
        this.measureStage();
        this.loadCampus(this.data.campus);
      }catch(err){this.sceneError(err);}
    });
  },
  // 量一次舞台与工具条高度，后续抽屉动画按解析高度直接改画布，不再反复查询节点
  measureStage(after){
    const q=this.createSelectorQuery();
    q.select('#stage').boundingClientRect();
    q.select('.map-toolbar').boundingClientRect();
    q.select('.grip').boundingClientRect();
    q.select('.peek').boundingClientRect();
    q.exec(([stage,bar,grip,peek])=>{
      if(!stage||!stage.height){this.resizeMap(after);return;}
      this.stageH=Math.round(stage.height);
      this.toolbarH=bar?Math.round(bar.height):48;
      if(grip&&grip.height)this.gripH=Math.round(grip.height);
      // 收起态高度 = 手柄 + peek 内容 + 安全区。
      // 绝不能量 #dock 本身：它的高度由 dockHeight 控制，而 dockHeight 又来自这个测量，
      // 会自锁放大（初始 176px 被当成内容高度反复垫高），这正是底部大片空白的根源。
      const wi=(wx.getWindowInfo?wx.getWindowInfo():(wx.getSystemInfoSync?wx.getSystemInfoSync():{}))||{};
      this.safeBottom=wi.safeArea?Math.max(0,Math.round((wi.screenHeight||wi.windowHeight||wi.safeArea.bottom)-wi.safeArea.bottom)):0;
      const content=(grip&&grip.height?grip.height:48)+(peek&&peek.height?peek.height:50);
      this.peekH=Math.round(content+this.safeBottom);
      if(this.collapsed()&&!this.dockTimer)this.setData({dockHeight:this.dockTarget(this.data.mode)});
      this.resizeMap(after);
    });
  },
  loadCampus(id){
    if(!this.view)return;
    const view=this.view,token=this.sceneToken={};
    const current=()=>!this.closed&&this.view===view&&this.sceneToken===token&&this.data.campus===id;
    this.setData({status:'正在绘制校园…'});
    view.onProgress=p=>{if(current())this.setData({status:'正在绘制校园 '+Math.round(p*100)+'%'});};
    view.load(id,()=>{
      if(!current())return;
      this.retriedScene=false;
      this.setData({status:''},()=>{
        if(!current())return;
        const route=this.route;
        this.resizeMap(()=>{
          if(!current())return;
          this.applyViewPreset();
          this.restoreSelection();
          this.restoreOverlay(route,false);
        });
        if(this.pendingShareId){
          const pid=this.pendingShareId;this.pendingShareId=null;
          if(byId.has(pid))this.select(pid);
        }
        if(this.pendingShareRoute){
          const r=this.pendingShareRoute;this.pendingShareRoute=null;
          this.openSharedRoute(r.from,r.to);
        }
      });
    },err=>{if(current())this.sceneError(err);});
  },
  retryCanvas(){
    if(this.closed||this.pageHidden)return;
    this.pausePlay();
    this.stopFling();
    this.sceneToken=null;
    this.startupToken=null;
    const old=this.view;
    this.view=null;
    old?.dispose();
    this.setData({orbit:0,status:'正在恢复画布…'},()=>{if(!this.closed&&!this.view)this.onReady();});
  },
  sceneError(err){
    console.error(err);
    this.pausePlay();
    if(this.view){this.view.dispose();this.view=null;}
    // 首次失败自动重试一次：内存紧张或上下文未就绪时建园可能抛错，重建往往能成功
    if(!this.retriedScene){
      this.retriedScene=true;
      this.setData({status:'正在重试绘制校园…'});
      setTimeout(()=>{if(!this.closed)this.onReady();},600);
      return;
    }
    this.setData({status:'3D 画布暂不可用，可继续搜索和查看步行步骤'});
  },
  // 转发/朋友圈共用的分享目标：正看着某栋楼就定位到那栋楼；否则有规划好的路线就把起终点带过去
  shareTarget(){
    const b=this.data.selected;
    if(b)return {title:b.name+' · aufe校园地图',query:'id='+encodeURIComponent(b.id)};
    const a=this.sharedRouteEnds();
    if(a)return {title:'路线：'+a.from.name+'→'+a.to.name+' · aufe校园地图',query:'from='+encodeURIComponent(a.from.id)+'&to='+encodeURIComponent(a.to.id)};
    return {title:'aufe校园地图 · 龙湖校区 3D 导览',query:''};
  },
  onShareAppMessage(){
    const s=this.shareTarget();
    return {title:s.title,path:'/pages/campus/index'+(s.query?'?'+s.query:'')};
  },
  onShareTimeline(){
    const s=this.shareTarget();
    return s.query?{title:s.title,query:s.query}:{title:s.title};
  },
  // 当前规划路线的起终点（地图选点不在 byId 里，不可分享）
  sharedRouteEnds(){
    if(!this.route||!this.legs||!this.legs.length)return null;
    const all=[...this.items,...this.pinOptions];
    const from=all[this.data.origin-1],to=all[this.data.end-1];
    if(!from||!to||from.campus!==to.campus||!byId.has(from.id)||!byId.has(to.id))return null;
    return {from,to};
  },
  // 从路线分享链接进来：切到所在校区后把起终点填回去并直接规划
  openSharedRoute(from,to){
    const a=byId.get(from),b=byId.get(to);
    if(!a||!b||a.campus!==b.campus||from===to)return;
    if(this.data.campus!==a.campus){this.pendingShareRoute={from,to};this.switchTo(a.campus);return;}
    const fi=this.items.findIndex(x=>x.id===from),ti=this.items.findIndex(x=>x.id===to);
    if(fi<0||ti<0)return;
    this.setData({selected:null,origin:fi+1,end:ti+1},()=>{this.tab('route',()=>this.plan());});
  },
  // 内存警告：先释放非当前校区缓存（最大头），再把渲染分辨率降到 1x
  handleMemoryWarning(){
    const freed=this.view&&this.view.releaseCached?this.view.releaseCached():0;
    if(this.view&&this.view.dpr>1){
      this.view.dpr=1;
      if(this.view.applyDpr)this.view.applyDpr();
    }
    if(freed||this.view)console.warn('[内存警告] 释放缓存校区',freed,'个，分辨率降至', this.view?this.view.dpr:'-');
  },
  // 从后台回来：WebGL 上下文可能被系统回收，丢了就重建，避免黑屏
  onShow(){
    this.pageHidden=false;
    if(this.closed||!this.view)return;
    if(this.view.contextAlive&&!this.view.contextAlive()){
      this.retryCanvas();
    }else if(!this.view.loading){
      this.restoreOverlay(this.route,false);
      // 前台恢复时即便没有路线，原生画布也可能已被清空。
      this.view.draw?.();
    }
  },
  // 退到后台时停掉导览与惯性，避免回到前台时镜头已经跑远
  onHide(){
    this.pageHidden=true;
    this.clearEndpointFocus();
    this.saveViewState();
    this.pausePlay();
    // 退到后台就停环游，回到前台不会发现镜头已经转了好几圈
    if(this.view)this.view.setOrbit(false);
    if(this.data.orbit)this.setData({orbit:0});
    this.stopFling();
  },
  onUnload(){
    this.clearEndpointFocus();
    this.saveViewState();
    this.closed=true;this.pausePlay();
    if(wx.offMemoryWarning&&this.memHandler)wx.offMemoryWarning(this.memHandler);
    this.stopFling();
    if(this.view){this.view.dispose();this.view=null;}
  },
  onResize(event){
    this.landscape = isLandscapeWindow(event?.size || wx.getWindowInfo?.() || wx.getSystemInfoSync?.());
    this.sheetY=null;this.sheetPeak=0;this.sheetV=0;
    this.stopFling();
    this.setData({dragging:false,dragHint:'',...(this.landscape?{dockMini:false}:{})},()=>this.measureStage());
  },
  resizeMap(after){
    const view=this.view;
    if(!view)return;
    const query=this.createSelectorQuery();
    query.select('#campus').boundingClientRect();
    query.select('#panel-scroll').boundingClientRect();
    query.select('#finder').boundingClientRect();
    query.exec(([rect,scroll,finder])=>{
      const panel=finder||scroll;
      if(this.closed||this.view!==view||!rect||!rect.width||!rect.height)return;
      this.canvasRect=rect;
      this.stageW=Math.round(rect.width);
      const below=!this.landscape&&panel&&panel.height>0&&panel.top>=rect.bottom-1;
      this.view.resize(rect.width,rect.height,rect.height+(below?panel.height:0));
      if(typeof after==='function')after();
    });
  },
  prepare(id){
    this.clearEndpointFocus();
    this.pausePlay();
    this.items=places(id);this.route=null;this.legs=[];this.pinOptions=[];
    this.searchList=null;this.endpointList=null;
    this.setData({campus:id,finderFocus:false,routePresets:ROUTE_PRESETS[id]||[],options:['请选择地点',...this.items.map(b=>b.name+' · '+b.id)],origin:0,end:0,selected:null,turns:[],step:0,summary:'',hint:'',query:'',results:[],searchTotal:0,routeTotal:0,pickSide:'',routeSide:'',routeQuery:'',routeMatches:[],editRoute:false,expanded:false},()=>{
      this.setData({sheetHint:this.hintText()});
    });
  },
  switchTo(id){
    if(this.data.campus===id)return;
    this.stopFling();
    if(this.view)this.view.setOrbit(false);
    if(this.data.orbit)this.setData({orbit:0});
    this.prepare(id);if(this.view){try{this.loadCampus(id);}catch(err){this.sceneError(err);}}
  },
  campusTap(e){
    const id=e.currentTarget.dataset.id;
    if(this.data.campus===id){
      if(!this.view||this.view.contextAlive?.()===false)this.retryCanvas();
      else if(!this.view.loading)this.view.draw();
      return;
    }
    const keepSearch=this.data.mode==='search';
    const query=this.data.query;
    this.switchTo(id);
    if(keepSearch)this.search(query);
    this.tab(keepSearch?'search':'map');
  },
  nextListAnchor(){
    return this.data.listAnchor==='finder-top-a'?'finder-top-b':'finder-top-a';
  },
  tab(mode,after){
    if(mode!=='route')this.pausePlay();
    this.clearEndpointFocus();
    const updates={mode,routeSide:'',routeQuery:'',routeMatches:[],dragging:false,dockMini:false,viewOpen:false};
    // 只预填空起点。直接导航到默认门时，留空让用户选实际出发地。
    if(mode==='route'&&!this.data.origin){
      const gate=this.data.campus==='west'?'W49':'E52';
      const index=this.items.findIndex(b=>b.id===gate)+1;
      if(index!==this.data.end)updates.origin=index;
    }
    if(mode!=='search')updates.finderFocus=false;
    if(mode==='search'){
      Object.assign(updates,this.searchData(this.data.query),{listAnchor:this.nextListAnchor()});
    }
    if(mode!=='map')this.lastMode=mode;
    updates.sheetHint=this.data.pickSide?this.data.hint||'点选地图上的道路或楼栋':this.hintText();
    this.setData(updates,()=>this.animateDock(this.dockTarget(mode),after));
  },
  // 抽屉切换只重排一次、重绘一次：动画交给内容层（CSS 缓入），画布不再逐帧重建，杜绝闪烁
  animateDock(target,done){
    clearTimeout(this.dockTimer);
    const auto=target===0;
    this.setData({dockHeight:auto?0:Math.round(target),autoHeight:auto},()=>{
      if(this.landscape){
        if(this.view)this.resizeMap(done);
        else if(typeof done==='function')done();
        return;
      }
      if(auto&&this.data.mode==='map'&&this.data.selected){
        this.resizeMap(done);
        return;
      }
      if(auto){
        // 按内容展开的搜索与路线面板需要等重新布局后测量。
        this.createSelectorQuery().select('#dock').boundingClientRect().exec(([box])=>{
          let dockH=box&&box.height?Math.round(box.height):0;
          // 量不到或量飞了（首次渲染、动画中）时回落到半屏，避免把地图压没
          if(!dockH||dockH<150||dockH>(this.stageH||600)-160)dockH=Math.round((this.stageH||600)*0.5);
          if(this.view&&this.stageW&&this.stageH){
            const canvasH=Math.max(140,this.stageH-dockH);
            // fitTo 只改缓冲区不渲染；framing 时下面的 center+fit+draw 统一画一次
            const changed=this.view.fitTo(this.stageW,canvasH,false);
            if(this.view.framing){this.view.centerProjection();this.view.fit();this.view.draw();}
            else if(changed)this.view.draw();
          }
          if(typeof done==='function')done();
        });
        return;
      }
      if(this.view&&this.stageW&&this.stageH){
        const canvasH=Math.max(140,this.stageH-Math.round(target));
        const changed=this.view.fitTo(this.stageW,canvasH,false);
        if(this.view.framing){this.view.centerProjection();this.view.fit();this.view.draw();}
        else if(changed)this.view.draw();
      }
      if(typeof done==='function')done();
    });
  },
  // 除收起态外，抽屉一律按内容高度；max-height 兜住长列表
  dockTarget(mode){
    // mini 态：只留手柄条（高度含安全区，与 peekH 口径一致）
    if(this.data.dockMini&&this.collapsed())return (this.gripH||48)+(this.safeBottom||0);
    return this.collapsed()?(this.peekH||120):0;
  },
  hintText(){
    const name=this.data.campus==='east'?'东校区':'西校区';
    return name+' · '+(this.items?this.items.length:0)+' 处地点 · 点楼看介绍';
  },
  collapsed(){return this.data.mode==='map'&&!this.data.pickSide&&!this.data.selected;},
  openSearch(){this.tab('search',()=>this.setData({finderFocus:true}));},
  openRoute(){this.tab('route');},
  // 借鉴微信官方 awesome-skyline segmented-half-screen 的方向优先吸附：
  // 点击一步到位——收起态(含 mini)直接展开完整面板，展开态收回 peek；
  // 不再要求"先收窄再展开"两步，避免点"展开"却变窄的反直觉。
  sheetToggle(){
    if(this.data.mode==='map'&&this.data.selected){this.closeCard();return;}
    if(this.collapsed()){this.tab(this.lastMode||'search');return;}
    this.tab('map');
  },
  // 面板档位高度（px）：mini 只留手柄 / peek 搜索入口 / full 按内容撑开
  snapHeights(){
    return {
      mini:(this.gripH||48)+(this.safeBottom||0),
      peek:(this.peekH||98)
    };
  },
  sheetStart(e){
    if(this.landscape)return; // Side panel is full height; the dedicated toggle remains usable.
    const t=e.touches&&e.touches[0];
    if(!t)return;
    // 手柄上的按钮自己处理点击，避免误触抽屉拖拽和吸附。
    if(e.target?.dataset?.grip==='btn'||e.currentTarget?.dataset?.grip==='btn'){
      this.sheetY=null;return;
    }
    this.sheetY=t.clientY;this.sheetT=Date.now();
    // 记录拖拽起点高度，跟手时以此为基准增减
    this.sheetBase=(this.data.autoHeight?(this.stageH||600)*.5:this.data.dockHeight);
    this.sheetPeak=0;this.sheetLast=0;this.sheetLastT=Date.now();
    if(this.data.mode!=='map'||!this.data.selected)this.setData({dragging:true});
  },
  sheetMove(e){
    if(this.sheetY==null)return;
    const t=e.touches&&e.touches[0];
    if(!t)return;
    const dy=t.clientY-this.sheetY;
    const now=Date.now();
    const segT=Math.max(1,now-(this.sheetLastT||now));
    // 最后一段瞬时速度：快速小幅甩动也该被识别为明确意图，
    // 用整段峰值/总时间会把这种甩动稀释掉。
    this.sheetV=(dy-(this.sheetLast||0))/segT;
    this.sheetLastT=now;
    this.sheetLast=dy;
    if(Math.abs(dy)>Math.abs(this.sheetPeak))this.sheetPeak=dy;
    if(this.data.mode==='map'&&this.data.selected)return;
    const levels=this.snapHeights();
    const full=(this.stageH||600)*.5;
    // 跟手：面板高度实时跟随手指，夹在 mini~full 之间；画布同步 fitTo 保持构图不跳
    const target=Math.max(levels.mini,Math.min(full,this.sheetBase-dy));
    this.setData({dockHeight:Math.round(target)});
    if(this.view&&this.stageW&&this.stageH){
      this.view.fitTo(this.stageW,Math.max(140,this.stageH-Math.round(target)));
    }
    let hint='';
    if(dy<-24)hint='松手展开';
    else if(dy>24)hint='松手收起';
    if(hint!==this.data.dragHint)this.setData({dragHint:hint});
  },
  sheetEnd(){
    if(this.sheetY==null)return;
    const moved=this.sheetPeak||0;
    const last=this.sheetLast||0;
    const elapsed=Math.max(1,Date.now()-this.sheetT);
    const fast=moved/elapsed;
    // 取"整段平均速度"与"最后一段速度"中较大的，快速收尾的甩动不会被漏掉
    const flick=Math.abs(this.sheetV||0)>Math.abs(fast)?this.sheetV:fast;
    this.sheetY=null;this.sheetPeak=0;this.sheetLast=0;this.sheetV=0;this.sheetLastT=0;
    const levels=this.snapHeights();
    // 方向优先（官方 segmented-half-screen 的核心）：最后一段的上/下滑决定吸附目标，
    // 距离和速度只用来判定"是否有明确意图"，避免拖到一半松手卡在中间档。
    const intent=Math.abs(moved)>=36||Math.abs(flick)>=0.4;
    // 方向以最后一段为准；若最后一段太短（手指停住再松手），退回整段方向
    const dir=Math.abs(last)>=6?last:moved;
    if(this.data.mode==='map'&&this.data.selected){
      if(intent&&dir>0)this.closeCard();
      return;
    }
    const up=intent?(dir<0):false;
    const wasCollapsed=this.collapsed();
    this.setData({dragging:false,dragHint:''});
    if(!intent){this.fire();this.sheetToggle();return;}
    if(up){
      // 上滑：mini/peek → 展开完整面板
      this.setData({dockMini:false});
      this.tab(this.lastMode||'search');
    }else{
      // 下滑：展开态 → peek；已是收起态 → mini 窄条
      if(wasCollapsed){this.setData({dockMini:true});this.animateDock(levels.mini);}
      else this.tab('map');
    }
    this.fire();
  },
  // 卡片下滑被系统手势打断时，和正常松手一样把拖拽状态清干净：
  // 只清 sheetY 会留下 sheetV，下一次轻点手柄会被误判成甩动
  cancelCardSwipe(){this.sheetY=null;this.sheetPeak=0;this.sheetLast=0;this.sheetV=0;this.sheetLastT=0;},
  fire(){try{wx.vibrateShort&&wx.vibrateShort({type:'light'})}catch(err){}},
  // 分步导览、动画巡航会持续几十秒，期间别让屏幕自动锁屏；暂停、结束、退后台都恢复
  keepScreen(on){
    const next=!!on;
    if(this.keepScreenOn===next)return;
    this.keepScreenOn=next;
    try{wx.setKeepScreenOn&&wx.setKeepScreenOn({keepScreenOn:next});}catch(err){}
  },
  searchData(query,allCampuses=this.data.allCampuses){
    const parsed=placeQuery(query);
    const cacheKey=this.data.campus+'|'+allCampuses+'|'+(this.data.catFilter||'')+'|'+query;
    if(this.searchList?.key!==cacheKey){
      // 收藏是跨校区行为：收藏分类用全部建筑作候选池，否则本校区的收藏在本校区外会「消失」。
      const pool=this.data.catFilter==='saved'?data.buildings:this.items;
      let places=pool.map(b=>({b,room:''}));
      if(parsed.q){
        places=data.buildings.map(b=>({b,...matchPlace(b,parsed)})).filter(result=>result.rank<3)
          .sort((a,b)=>a.rank-b.rank||Number(b.b.campus===this.data.campus)-Number(a.b.campus===this.data.campus));
      }else if(parsed.campus){
        // 只搜了校区名：列出该校区全部地点（仍受下方分类筛选约束）
        places=data.buildings.filter(b=>b.campus===parsed.campus)
          .sort((a,b)=>a.name.localeCompare(b.name,'zh')).map(b=>({b,room:''}));
      }else if(allCampuses&&this.data.catFilter!=='saved'){
        // 收藏分类的池子已是全量，再补另一校区会重复成两条。
        const otherCampus=this.data.campus==='west'?'east':'west';
        places=places.concat(data.buildings.filter(b=>b.campus===otherCampus)
          .sort((a,b)=>a.name.localeCompare(b.name,'zh')).map(b=>({b,room:''})));
      }
      const group=CAT_GROUPS.find(g=>g.k===(this.data.catFilter||''))||CAT_GROUPS[0];
      const rows=places.filter(({b})=>group.k==='saved'?this.savedPlaces?.has(b.id):inGroup(b,group)).map(({b,room})=>({
        id:b.id,name:b.name,room,accent:b.accent||'#b6503c',
        sub:(b.campus==='west'?'西校区':'东校区')+' · '+(room?room+' 教室所在楼':b.cat+' · '+b.id)
      }));
      this.searchList={key:cacheKey,rows};
    }
    const {rows}=this.searchList;
    return {query,searchTotal:rows.length,results:rows};
  },
  search(query){
    this.setData({...this.searchData(query),listAnchor:this.nextListAnchor()});
  },
  toggleSaved(){
    const place=this.data.selected;
    if(!place)return;
    const next=new Set(this.savedPlaces);
    if(next.has(place.id))next.delete(place.id);else next.add(place.id);
    try{wx.setStorageSync('campus3d.saved',[...next]);}
    catch(err){wx.showToast({title:'收藏未保存，请重试',icon:'none'});return;}
    this.savedPlaces=next;
    this.searchList=this.endpointList=null;
    this.setData({selected:{...place,saved:next.has(place.id)}});
  },
  pickCat(e){
    const cat=e.currentTarget.dataset.cat||'';
    this.searchList=null;
    this.setData({catFilter:cat,listAnchor:this.nextListAnchor()},()=>{
      this.setData(this.searchData(this.data.query));
    });
  },
  toggleFinderScope(){
    const allCampuses=!this.data.allCampuses;
    // 保留当前输入：用户搜了一半再切"两校区"不该把词清空，
    // 有 query 时 searchData 本就跨校区检索，切换照常生效。
    const q=this.data.routeSide?this.data.routeQuery:this.data.query;
    this.setData({allCampuses,...this.searchData(q,allCampuses),listAnchor:this.nextListAnchor()});
  },
  finderInput(e){
    if(this.data.routeSide)this.typeEndpoint(e);
    else this.search(e.detail.value);
  },
  // 键盘「搜索」键：先按确认时的输入刷新结果，再选第一条（唯一结果时就是它）
  confirmSearch(e){
    const value=e&&e.detail&&typeof e.detail.value==='string'?e.detail.value:null;
    if(this.data.routeSide){
      if(value!==null&&value!==this.data.routeQuery)this.typeEndpoint({detail:{value}});
      const first=this.data.routeMatches[0];
      if(first)this.applyEndpoint({currentTarget:{dataset:{index:first.index}}});
      return;
    }
    if(value!==null&&value!==this.data.query)this.search(value);
    const first=this.data.results[0];
    if(first)this.finderChoice({currentTarget:{dataset:{id:first.id}}});
  },
  // 失焦后复位，保证下次进入搜索时 focus 由 false→true 能再次拉起键盘
  finderBlur(){this.clearEndpointFocus();if(this.data.finderFocus)this.setData({finderFocus:false});},
  clearFinder(){
    if(this.data.routeSide)this.typeEndpoint({detail:{value:''}});
    else this.search('');
  },
  finderChoice(e){
    if(this.data.routeSide)this.applyEndpoint(e);
    else{
      const id=e.currentTarget.dataset.id;
      const room=this.data.results.find(result=>result.id===id)?.room;
      this.recordSearch(this.data.query);
      this.select(id,true,room);
    }
  },
  select(id,fromList=true,room=''){
    const b=byId.get(id);if(!b)return;
    this.stopFling();
    this.recordRecent(id);
    this.switchTo(b.campus);
    // 带上类别色和标签，供信息卡做类型识别（色点呼应地图上的建筑类别色）
    const desc=room?`${room} 教室的位置请看楼内指引。\n${b.desc||''}`:b.desc;
    const selected={id,saved:!!this.savedPlaces?.has(id),name:b.name,desc,cat:b.cat,accent:b.accent||'#b6503c',tags:(b.tags||[]).slice(0,3)};
    const patch={selected,finderFocus:false};
    // 列表选楼会把镜头挪到楼前（focus），不再是预设档位，档位按钮回到中性态
    if(fromList)patch.viewMode='home';
    this.setData(patch,()=>{
      this.tab('map',()=>{
        if(this.data.mode!=='map'||this.data.selected?.id!==id||!this.view||this.view.campus.id!==b.campus)return;
        this.view.model.state.selected=b;
        this.view.model.setSelected(b);
        if(fromList)this.view.focus(b);
        else this.view.focusSelection(b);
      });
    });
  },
  clearSelection(){
    if(this.view?.model){
      this.view.cancelTween();
      this.view.model.state.selected=null;
      this.view.model.setSelected(null);
      this.view.queueDraw();
    }
  },
  closeCard(){
    if(!this.data.selected)return;
    this.clearSelection();
    this.setData({selected:null,autoHeight:false,dockHeight:this.snapHeights().peek},()=>this.resizeMap());
  },
  fromCard(e){
    const side=e.currentTarget.dataset.side;
    const index=this.items.findIndex(b=>b.id===this.data.selected?.id);
    if(index<0||!['origin','end'].includes(side))return;
    this.clearSelection();
    this.setData({[side]:index+1,selected:null},()=>{
      this.tab('route');
      this.plan();
    });
  },
  pickStart(){this.beginPick('origin');},
  pickEnd(){this.beginPick('end');},
  beginPick(side){
    if(!this.view)return;
    this.setData({pickSide:side,selected:null,hint:''});
    this.tab('map');
  },
  cancelPick(){this.setData({pickSide:'',hint:''});this.tab('route');},
  pickRoute(x,y){
    const side=this.data.pickSide;
    if(!['origin','end'].includes(side)||!this.view)return;
    const hitBuilding=byId.get(this.view.pick(x,y));
    const index=hitBuilding?this.items.indexOf(hitBuilding):-1;
    if(index>=0 && !['公园','广场','湖','田径场','停车场'].includes(hitBuilding.cat)){
      this.setData({[side]:index+1,pickSide:''});this.tab('route');this.plan();return;
    }
    const point=this.view.point(x,y);
    const graph=routing.walkingGraph(this.view.campus,this.items);
    const hit=point&&routing.nearestWalkingPoint(graph,point);
    if(!hit||hit.distance>10){this.setData({hint:'这一点离步道较远，请点在路面或楼栋上。'});return;}
    // 序号随选点保存，不随起终点互换、搜索排序或楼栋数量变化。
    const n=this.pinOptions.length;
    this.pinOptions.push({id:'pin-'+n,name:'地图选点 '+(n+1),campus:this.data.campus,mapPin:hit});
    this.endpointList=null;
    const pins=this.pinOptions.map(p=>p.name+' · '+(p.mapPin.edge.name||'步道'));
    this.setData({[side]:this.items.length+pins.length,pickSide:'',options:[...this.data.options.slice(0,this.items.length+1),...pins]});
    this.tab('route');this.plan();
  },
  clearEndpointFocus(){
    clearTimeout(this.endpointFocusTimer);
    this.endpointFocusTimer=null;
  },
  openEndpoint(e){
    const side=e.currentTarget.dataset.side;
    if(side!=='origin'&&side!=='end')return;
    this.pausePlay();
    this.clearEndpointFocus();
    this.endpointList=null;
    this.setData({routeSide:side,...this.endpointData('',side),listAnchor:this.nextListAnchor()},()=>this.resizeMap());
    // 等抽屉展开再拉起键盘；切换面板、快速选点和退后台都要取消。
    this.endpointFocusTimer=setTimeout(()=>{
      this.endpointFocusTimer=null;
      if(!this.closed&&this.data.routeSide===side)this.setData({finderFocus:true});
    },220);
  },
  endpointData(query,side=this.data.routeSide){
    const parsed=placeQuery(query);
    const cacheKey=side+'|'+this.data.campus+'|'+this.pinOptions.length+'|'+query;
    if(this.endpointList?.key!==cacheKey){
      // 空查询优先展示本校区最近浏览，保留原索引供选点和互换使用。
      const recent=query.trim()?[]:this.recentIds||[];
      // 单独输入选点编号时精确匹配，避免 1 同时命中 10、11 等。
      const numberedPin=/^地图选点\d+$/.test(parsed.q);
      const rows=[...this.items,...this.pinOptions].map((b,i)=>{
        const sub=b.mapPin?(b.mapPin.edge.name||'步道'):[b.cat,b.id].join(' · ');
        if(!query.trim()&&this.savedPlaces?.has(b.id))return {id:b.id,index:i+1,name:b.name,sub:'收藏 · '+sub,rank:-6};
        const pos=recent.indexOf(b.id);
        if(pos>=0)return {id:b.id,index:i+1,name:b.name,sub:'最近 · '+sub,rank:pos-recent.length};
        if(!query.trim()){
          let rank=0;
          if(side==='origin'&&b.cat==='校门')rank=-0.5;
          if(side==='end'){
            if(['W03','E02'].includes(b.id))rank=-0.9;
            else if(b.id==='W75')rank=-0.8;
            else if(b.cat==='教学楼')rank=-0.7;
            else if(b.cat==='行政楼'&&!b.name.includes('待核'))rank=-0.6;
          }
          return {id:b.id,index:i+1,name:b.name,sub,rank};
        }
        // 内部 pin-0 等不是展示编号；支持用整条可见标签检索。
        if(numberedPin&&b.mapPin&&key(b.name)!==parsed.q)return {rank:3};
        if(parsed.campus&&b.campus!==parsed.campus)return {rank:3};
        const place=b.mapPin?{name:b.name,campus:b.campus,tags:[sub,b.name+sub]}:b;
        const match=parsed.q?matchPlace(place,parsed):{rank:0,room:''};
        const rank=!parsed.campus&&parsed.q&&key(sub).includes(parsed.q)?Math.min(match.rank,2):match.rank;
        return {id:b.id,index:i+1,name:b.name,sub:match.room?match.room+' 教室所在楼':sub,rank};
      }).filter(r=>r.rank<3).sort((a,b)=>a.rank-b.rank||a.index-b.index);
      this.endpointList={key:cacheKey,rows};
    }
    const {rows}=this.endpointList;
    return {routeQuery:query,routeMatches:rows,routeTotal:rows.length};
  },
  typeEndpoint(e){
    const query=e.detail.value;
    this.setData({...this.endpointData(query),listAnchor:this.nextListAnchor()});
  },
  cancelEndpoint(){
    this.clearEndpointFocus();
    this.setData({routeSide:'',routeQuery:'',routeMatches:[],finderFocus:false},()=>this.resizeMap());
  },
  applyEndpoint(e){
    const side=this.data.routeSide,index=Number(e.currentTarget.dataset.index);
    if(!['origin','end'].includes(side)||!this.data.routeMatches.some(r=>r.index===index))return;
    this.clearEndpointFocus();
    this.setData({[side]:index,routeSide:'',routeQuery:'',routeMatches:[],finderFocus:false});
    this.plan();this.resizeMap();
  },
  swap(){this.setData({origin:this.data.end,end:this.data.origin});this.plan();},
  pickRoutePreset(e){
    const {from,to}=e.currentTarget.dataset;
    const origin=this.items.findIndex(b=>b.id===from)+1;
    const end=this.items.findIndex(b=>b.id===to)+1;
    if(!origin||!end||origin===end)return;
    this.clearEndpointFocus();
    this.setData({origin,end,routeSide:'',routeQuery:'',routeMatches:[],finderFocus:false});
    this.plan();
  },
  toggleRouteEdit(){
    this.pausePlay();
    this.setData({editRoute:!this.data.editRoute,expanded:false},()=>this.resizeMap());
  },
  nextStep(){
    if(!this.route)return;
    this.pausePlay(); // 手动操作接管，避免与自动播放叠加导致节奏错乱
    if(this.data.step+1===this.legs.length){this.stop();return;}
    this.showStep(this.data.step+1);
  },
  // 自动导览：按每步实际距离给停留时间——短步快过、长步多停，到终点自动停。
  // 人走 5 米约 4 秒，但手机上逐字读提示也需要时间，所以取"阅读时间 + 步行时间"的折中。
  stepDelay(leg){
    const d=(leg&&leg.dist)||0;
    return Math.max(1200,Math.min(3600,900+d*12));
  },
  takeGuideCamera(){
    // 面板按钮不经过画布手势。导览接管时保留环游方向，但不自动恢复环游。
    this.stopFling();
    if(this.view?.orbitOn||this.data.orbit){
      this.view?.setOrbit(false);
      if(this.data.orbit)this.setData({orbit:0});
    }
  },
  restoreOverlay(route,fit){
    const view=this.view;
    if(!route||this.route!==route||this.closed||this.pageHidden||!view||view.overlay||!view.showRoute)return;
    // A late layout may race the first demo tick. Never refit during playback.
    view.showRoute(route,fit&&!this.demo);
    view.step(route,this.legs[this.data.step]);
    if(this.data.mode==='route'&&this.demo&&this.demoPoint?.route===route){
      const {marker,along,point}=this.demoPoint;
      view.followWalk?.(marker,along,point,this.data.demoSpeed);
      view.setDemoMarker?.(point);
    }
  },
  // 视角档位只写进 data 不够：切校区、重进恢复、画布重建都会把镜头摆回全景，
  // 档位按钮却还亮着。模型就绪后把当前档位真正落到镜头上，按钮与画面才一致。
  applyViewPreset(){
    const preset=this.data.viewMode;
    if(!this.view||!this.view.model||!preset||preset==='home')return;
    this.view.setView(preset);
  },
  // 画布重建后地点卡还开着，高亮环和标签优先级却丢了：按当前选中补回去
  restoreSelection(){
    const sel=this.data.selected,b=sel&&byId.get(sel.id);
    if(!this.view||!this.view.model||!b||this.view.model.campusId!==b.campus)return;
    this.view.model.state.selected=b;
    this.view.model.setSelected(b);
  },
  restoreCruiseMode(){
    if(this.walkTouch)this.cancel();
    if(this.beforeCruiseMode==null)return;
    const viewMode=this.beforeCruiseMode;
    this.beforeCruiseMode=null;
    if(!this.closed&&this.data.viewMode!==viewMode)this.setData({viewMode});
  },
  cancelDemo(){
    this.restoreCruiseMode();
    this.demoPoint=null;
    this.keepScreen(false);
    if(this.demo){this.demo.cancel();this.demo=null;this.view?.clearDemoMarker?.();}
    if(!this.closed&&this.data.demoState)this.setData({demoState:'',demoLabel:'',demoHint:''});
  },
  resetFollow(){
    if(!this.demoPoint||!this.view)return;
    this.stopFling();
    this.view.recenterWalk();
    this.setData({viewOpen:false,viewMode:'ground'});
  },
  // 巡航/导览态的终点纠错：直接带上当前终点建筑跳转 map-feedback，
  // 不必先退出路线再点开地点卡。地图选点没有 byId 记录，回落到通用反馈页。
  correctPlace(){
    const all=[...this.items,...this.pinOptions];
    const dest=all[this.data.end-1];
    const id=dest&&byId.has(dest.id)?dest.id:'';
    wx.navigateTo({url:'/pages/map-feedback/index?campus='+this.data.campus+(id?'&id='+id:'')});
  },
  cycleDemoSpeed(){
    const speed=this.data.demoSpeed;
    this.setData({demoSpeed:speed===1?2:speed===2?0.5:1});
  },
  toggleDemo(){
    if(this.closed||this.pageHidden||this.data.mode!=='route'||this.data.editRoute||
       this.data.expanded||this.data.routeSide||!this.route||!this.legs.length)return;
    if(this.demo&&this.data.demoState==='playing'){this.demo.pause();this.keepScreen(false);return;}
    this.takeGuideCamera();
    if(this.demo&&this.data.demoState==='paused'){this.demo.resume();this.keepScreen(true);return;}
    this.pausePlay();
    const route=this.route, all=[...this.items,...this.pinOptions];
    const marker=createDemoMarker(route);
    this.beforeCruiseMode=this.data.viewMode;
    this.setData({viewMode:'ground',viewOpen:false});
    // Match cumulative geometry to the same source indices as walkingDirections.
    const distances=[0];
    for(let i=1;i<route.points.length;i++){
      const a=route.points[i-1],b=route.points[i];
      distances.push(distances[i-1]+Math.hypot(b[0]-a[0],b[1]-a[1]));
    }
    let index=0;
    const demo=this.demo=createDemoController({schedule:(fn,ms)=>setTimeout(fn,Math.ceil(ms/this.data.demoSpeed)),clear:clearTimeout,onFrame:frame=>{
      if(this.demo!==demo||this.route!==route||this.closed||this.pageHidden)return;
      const {status,percent,along}=frame;
      const left=displayMeters(route.distance-along);
      const label=status==='playing'?percent+'% · 剩 '+left+' 米':status==='paused'?'暂停 · 剩 '+left+' 米':
        status==='complete'?'模拟完成 · 100%':status==='nearby'?'模拟结束 · 终点附近':'模拟中断 · 请看步骤';
      if(status==='complete')index=this.legs.length-1;
      else if(status==='playing'){
        while(index<this.legs.length-2&&along>=distances[this.legs[index].to])index++;
      }
      if(this.data.step!==index)this.showStep(index);
      // Offline model only: hold the dot when paused; remove it on every
      // terminal frame. A missing canvas never blocks the text directions.
      const point=(status==='playing'||status==='paused')&&marker?.pointAt(along);
      this.demoPoint=point?{route,point,marker,along}:null;
      if(point){
        if(status==='playing')this.view?.followWalk?.(marker,along,point,this.data.demoSpeed);
        else this.view?.pauseWalk?.();
        this.view?.setDemoMarker?.(point);
      }
      else {this.view?.clearDemoMarker?.();this.restoreCruiseMode();this.keepScreen(false);}
      // 使用原始折线累计距离，不累加各段已四舍五入的显示值。
      let hint='';
      if(point&&this.legs[index]){
        const leg=this.legs[index],next=this.legs[index+1];
        const gap=displayMeters(distances[leg.to]-along);
        const dest=all[this.data.end-1];
        if(index===this.legs.length-2&&gap<=50&&dest.detail?.arrival){
          const arrival=dest.detail.arrival.replace(/^到达/,'');
          hint=(gap?'前方约 '+gap+' 米到达':'已到达')+arrival;
          if(/待核/.test(dest.name+dest.desc))hint+=' 请以现场标识为准。';
        }else if(next?.turn&&gap<=30){
          hint=(gap<=3?'前方':'向'+leg.direction+'走 '+gap+' 米后')+next.turn+(next.road?'，进入'+next.road:'');
        }else if(index===this.legs.length-2&&gap<=30){
          hint=gap?'前方 '+gap+' 米到达'+all[this.data.end-1].name:'已到达目的地附近';
        }else if(leg.direction&&gap>0){
          hint=(leg.road?'沿'+leg.road:'')+'向'+leg.direction+'走约 '+gap+' 米';
        }
      }
      // 巡航走到终点/终点附近时轻震一次，只在状态刚切换时触发
      if((status==='complete'||status==='nearby')&&this.data.demoState!==status)this.fire();
      if(this.data.demoLabel!==label||this.data.demoHint!==hint||this.data.demoState!==status)
        this.setData({demoState:status,demoLabel:label,demoHint:hint});
    }});
    demo.start(route,all[this.data.origin-1],all[this.data.end-1]);
    this.keepScreen(true);
  },
  togglePlay(){
    this.cancelDemo();
    this.jumpToken=null;
    if(this.data.playing){this.pausePlay();return;}
    if(!this.route||!this.legs.length)return;
    // 导览按钮在抽屉面板里，不经过画布的 start()，残留惯性不会被它掐掉。
    // 不掐的话：松手甩一下立刻点「开始导览」，画面还在惯性滑行，刚框好的路线被拖走。
    this.takeGuideCamera();
    if(this.data.step>=this.legs.length-1)this.showStep(0);
    this.setData({playing:true});
    this.keepScreen(true);
    this.schedulePlay(Math.min(1400,this.stepDelay(this.legs[this.data.step])));
  },
  schedulePlay(delay){
    // 已出队的旧回调可能晚于暂停、换线或重新播放；不依赖可复用的计时器编号。
    const token=this.playToken={};
    this.playTimer=setTimeout(()=>{
      if(this.playToken!==token)return;
      this.playToken=null;this.playTimer=null;
      this.playTick();
    },delay);
  },
  playTick(){
    if(!this.data.playing||!this.route||this.closed)return;
    const next=this.data.step+1;
    if(next>=this.legs.length){this.pausePlay();return;}
    this.showStep(next);
    // 自动翻步时把镜头框到当前路段（手动点下一步/上一步会暂停导览，不抢镜头）
    const leg=this.legs[next];
    if(leg&&leg.to>leg.from&&this.view&&this.route)this.view.frame(this.route.points.slice(leg.from,leg.to+1));
    // 分步导览自动走到下一步时轻震一下：手机揣兜里也能感觉到拐弯/到站提示
    this.fire();
    this.schedulePlay(this.stepDelay(this.legs[next]));
  },
  pausePlay(){
    this.cancelDemo();
    this.jumpToken=null;
    this.playToken=null;
    clearTimeout(this.playTimer);this.playTimer=null;
    if(this.data.playing)this.setData({playing:false});
  },
  plan(){
    this.pausePlay();
    this.route=null;this.legs=[];if(this.view){this.view.clearRoute();this.view.draw();}
    this.setData({turns:[],step:0,summary:'',hint:'',expanded:false});
    const all=[...this.items,...this.pinOptions];
    const a=all[this.data.origin-1],b=all[this.data.end-1];if(!a||!b)return;
    const c=data.school.campuses.find(c=>c.id===this.data.campus);
    const route=routing.findWalkingRoute(routing.walkingGraph(c,this.items),a,b);
    const {status}=classifyRouteStart(route,a,b);
    if(status!=='ready'){
      const hint=status==='same-selection'?'起终点相同，请换一个地点。':
        status==='shared-access'?'两处的步道落点很近，请留意现场指示。':
        status==='unavailable'?'两处之间暂无可用路线。':'路线数据异常，请重新选点。';
      this.setData({hint});
      return;
    }
    const via=byId.get(b.detail&&b.detail.routeVia);
    this.legs=routing.walkingDirections(route,{...b,approachName:via&&via.name});
    this.route=route;
    const view=this.view,scene=this.sceneToken;
    const current=()=>!this.closed&&this.route===route&&this.view===view&&this.sceneToken===scene;
    this.setData({selected:null,editRoute:false,viewMode:'home',turns:this.legs.map(s=>s.text),summary:a.name+' → '+b.name+' · 约 '+displayMeters(route.distance)+' 米 · 步行约 '+Math.ceil(route.distance/75)+' 分钟'},()=>{
      if(current())this.resizeMap(()=>{if(current())this.restoreOverlay(route,true);});
    });
  },
  showStep(step){if(!this.route||!Number.isInteger(step)||!this.legs[step])return;this.setData({step});if(this.view)this.view.step(this.route,this.legs[step]);},
  advance(e){this.pausePlay();this.showStep(Math.min(this.legs.length-1,Math.max(0,this.data.step+Number(e.currentTarget.dataset.dir))));},
  showAll(){this.pausePlay();this.setData({expanded:!this.data.expanded},()=>this.resizeMap());},
  // 把摘要和全部步骤拼成纯文本发到剪贴板：不打开小程序也能看路线
  copySteps(){
    const turns=this.data.turns||[];
    if(!this.route||!turns.length)return;
    const text=[this.data.summary,...turns.map((t,i)=>(i+1)+'. '+t)].join('\n');
    try{wx.setClipboardData&&wx.setClipboardData({data:text});}catch(err){}
  },
  jump(e){
    const raw=e.currentTarget.dataset.index;
    const index=typeof raw==='string'&&/^\d+$/.test(raw)?Number(raw):raw;
    const route=this.route,leg=this.legs?.[index];
    if(!route||this.closed||this.pageHidden||this.data.mode!=='route'||!Number.isInteger(index)||!leg)return;
    this.pausePlay();
    this.stopFling();
    // 换线、手动接管或退出面板后，已排队的回调不能再推进指引或抢镜头。
    const token=this.jumpToken={};
    const current=()=>this.jumpToken===token&&!this.closed&&!this.pageHidden&&this.data.mode==='route'&&
      this.route===route&&this.legs[index]===leg;
    this.setData({expanded:false},()=>{
      if(!current())return;
      this.showStep(index);
      this.resizeMap(()=>{
        if(!current()||this.data.step!==index||!this.view)return;
        this.jumpToken=null;
        this.view.frame(route.points.slice(leg.from,leg.to+1));
        this.resetViewMode();
      });
    });
  },
  // 看全程：先停自动导览，否则导览的下一步会把镜头从全程视角抢回单段；
  // 再掐惯性，否则刚框好的全程视角会被残留惯性拖走。
  overview(){
    this.pausePlay();
    this.stopFling();
    if(this.view&&this.route){this.view.frame(this.route.points);this.resetViewMode();}
  },
  // 镜头被框到路线全程（近俯视）后已不在任何预设档位上，档位按钮回到中性态
  resetViewMode(){if(this.data.viewMode!=='home')this.setData({viewMode:'home'});},
  stop(){
    this.pinOptions=[];
    this.setData({origin:0,end:0,editRoute:false,options:this.data.options.slice(0,this.items.length+1)});
    this.plan();this.tab('map');
  },
  // 缩放键同理：view.zoom() 只 stopOrbit，惯性帧仍会接着拖 target，
  // 表现成「点了放大，画面却继续往惯性方向滑」。
  zoomMap(e){
    this.jumpToken=null;this.stopFling();
    const ratio=Number(e.currentTarget.dataset.ratio);
    if(this.demoPoint){this.view?.adjustWalk?.({ratio});return;}
    this.view?.zoom(ratio);
  },
  // 视角预设：全景 / 45° / 俯视 / 贴地。菜单浮在标题栏下方（原生 canvas 之上压不住，只能放在栏内）
  toggleViewMenu(){
    if(!this.view)return;
    this.setData({viewOpen:!this.data.viewOpen});
    this.fire();
  },
  pickView(e){
    const preset=e.currentTarget.dataset.preset||'home';
    if(this.demoPoint){
      this.stopFling();
      this.view?.adjustWalk?.({preset});
      this.setData({viewOpen:false,viewMode:preset});
      this.fire();
      return;
    }
    // 同 home()：切档位是明确意图，先掐惯性，否则缓动会被惯性帧 cancelTween 掉
    this.stopFling();
    this.setData({viewOpen:false,viewMode:preset,orbit:0});
    // 环游中选档位必须先停环游：环游 tick 每帧 cancelTween，档位缓动永远到不了
    if(this.view){this.view.setOrbit(false);this.view.setView(preset);}
    this.keepScreen(false);
    this.fire();
  },
  // 自动环游：相机绕校园中心匀速转。任何手势、选中建筑、切校区都会自动停。
  // 四态循环：关 → 1× → 2× → 慢速(0.5×) → 关。复用同一按钮，不额外占档位栏空间；
  // 已在环游时点击只换速度，不重启镜头。
  toggleOrbit(){
    if(!this.view)return;
    const cur=this.data.orbit||0;
    const next=(cur+1)%4;
    if(next&&(this.data.playing||this.demo))this.pausePlay();
    const mul=[1,1,2,.5][next];
    // 开环游＝明确的模式切换，残留的惯性必须让位：fling 的每一帧都会走
    // view.transform()，虽然那里已经对惯性帧不调 stopOrbit，但惯性还会带着
    // target 平移，和环游抢镜头。这里直接掐掉惯性，从源头断干净。
    if(next)this.stopFling();
    this.setData({orbit:next,viewOpen:false});
    this.view.onOrbitStop=()=>{if(!this.closed&&this.data.orbit)this.setData({orbit:0});this.keepScreen(false);};
    this.view.setOrbit(next>0,mul,this.data.orbitDir||1);
    this.keepScreen(next>0);
    this.fire();
  },
  // 环游方向：只在环游中出现。切换不重启镜头（只改角度增量的符号），画面不会一顿。
  flipOrbit(){
    if(!this.view||!this.data.orbit)return;
    const dir=(this.data.orbitDir||1)>0?-1:1;
    this.setData({orbitDir:dir});
    this.view.setOrbit(true,null,dir);
    this.saveViewState();
    this.fire();
  },
  home(){
    this.cancelDemo();
    // 惯性还没停就按全景，残留的 fling 帧会把刚起步的 320ms 缓动 cancelTween 掉，
    // 再顺着惯性把 target 拖回边界 —— 表现成「按了全景，画面不回中还被拽走」。
    this.stopFling();
    if(this.data.selected)this.clearSelection();
    if(this.view){this.view.setOrbit(false);this.view.setView('home');}
    this.setData({selected:null,viewOpen:false,viewMode:'home',orbit:0},()=>this.resizeMap());
  },
  toggleNight(){
    const night=!this.data.night;
    this.setData({night});
    if(this.view)this.view.setNight(night);
    wx.showToast?.({title:night?'夜景模式 · 灯光已亮起':'白天模式',icon:'none',duration:1200});
  },
  // 地名显隐：看建筑全貌时关掉标签，避免遮挡（借鉴北航校园 3D 的"显示地名"）
  toggleLabels(){
    const on=!this.data.labelsOn;
    this.setData({labelsOn:on},()=>{
      if(this.view){this.view.labelsOn=on;if(this.view.model)this.view.model.state.labelsOn=on;this.view.queueDraw();}
    });
    this.fire();
  },
  resetTwist(){this.twistTravel=0;this.rotatingGesture=false;},
  start(e){
    if(!this.view||!e.touches.length)return;
    this.jumpToken=null;
    if(this.demoPoint){
      this.stopFling();
      if(this.data.viewOpen)this.setData({viewOpen:false});
      this.walkTouch=true;
      this.prev=gesture(e.touches,this.canvasRect);
      this.drag=true;
      this.resetTwist();
      return;
    }
    // 用户自己操作地图即视为接管，自动导览让位
    if(this.data.playing||this.demo)this.pausePlay();
    if(this.data.viewOpen)this.setData({viewOpen:false});
    this.dismissGestureTip();
    this.stopFling();
    if(this.data.selected)this.view.cancelTween();
    const next=gesture(e.touches,this.canvasRect);
    if(next.count===1&&!this.prev){this.down=next;this.drag=false;}
    else this.drag=true;
    this.prev=next;
    this.resetTwist();
  },
  move(e){
    if(!this.view||!this.prev||!e.touches.length)return;
    const next=gesture(e.touches,this.canvasRect),prev=this.prev;
    if(!Number.isFinite(next.x)||!Number.isFinite(next.y))return;
    if(next.count!==prev.count){this.prev=next;this.drag=true;this.resetTwist();return;}
    if(!this.drag){
      if(Math.hypot(next.x-this.down.x,next.y-this.down.y)<9)return;
      this.drag=true;
      // 手动拖过一次，机位就不再是预设值，按钮回到中性态
      if(this.data.viewMode!=='home')this.setData({viewMode:'home'});
    }
    let ratio=1,twist=0,pitch=0;
    if(next.count===2){
      // 双指上下移动改俯仰：上推贴地看立面，下拉回到俯视
      pitch=-(next.y-prev.y)*0.0032;
    }
    if(next.count===2&&next.span>12&&prev.span>12){
      ratio=Math.max(.72,Math.min(1.38,next.span/prev.span));
      const delta=next.angle-prev.angle;
      const angle=Math.atan2(Math.sin(delta),Math.cos(delta));
      if(this.rotatingGesture)twist=angle;
      else{
        this.twistTravel+=angle;
        if(Math.abs(this.twistTravel)>ROTATION_THRESHOLD){
          this.rotatingGesture=true;
          twist=this.twistTravel-Math.sign(this.twistTravel)*ROTATION_THRESHOLD;
        }
      }
    }
    if(this.walkTouch){
      const yaw=next.count===1?(next.x-prev.x)*.006:twist;
      if(next.count===1)pitch=-(next.y-prev.y)*.004;
      this.view.adjustWalk?.({ratio,yaw,pitch});
      this.prev=next;
      return;
    }
    this.view.transform(prev,next,ratio,twist,pitch);
    const now=Date.now();
    const dt=Math.max(8,now-(this.mvT||now-16));
    this.vel={x:(next.x-prev.x)/dt,y:(next.y-prev.y)/dt};
    this.mvT=now;this.lastPt=next;
    this.prev=next;
  },
  finish(e){
    if(!this.prev)return;
    if(e.touches.length){this.prev=gesture(e.touches,this.canvasRect);this.drag=true;this.resetTwist();return;}
    if(this.walkTouch){this.cancel();return;}
    if(this.view&&this.prev&&!this.drag){
      const {x,y}=this.prev;
      if(this.data.pickSide)this.pickRoute(x,y);
      else{
        const id=this.view.pick(x,y);
        const now=Date.now();
        // 空白处双击回到全景，给"转晕了"一个出口
        const dbl=id==null&&this.lastTapAt&&now-this.lastTapAt<280&&Math.hypot(x-this.lastTapX,y-this.lastTapY)<28;
        if(dbl){this.lastTapAt=0;this.prev=null;this.home();return;}
        this.lastTapAt=id?0:now;this.lastTapX=x;this.lastTapY=y;
        if(id&&id!==this.data.selected?.id)this.select(id,false);
        else if(!id&&this.data.mode==='map')this.closeCard();
      }
    }
    if(this.drag)this.fling();
    this.prev=null;
  },
  // 松手后的惯性：交给 canvas 的 requestAnimationFrame 驱动（与绘制同一时钟，
  // 不再用 setTimeout(16) 造成节拍抖动）；位移与衰减都按真实 delta 折算，
  // 高刷屏/掉帧时手感一致。撞边界仍由 limitCamera 兜住。
  stopFling(){
    this.vel=null;
    if(this.flingFrame!=null&&this.view&&this.view.cancelFrame)this.view.cancelFrame(this.flingFrame);
    this.flingFrame=null;
    if(this.flingTimer){clearTimeout(this.flingTimer);this.flingTimer=null;}
  },
  scheduleFling(step){
    const raf=this.view&&this.view.requestFrame;
    if(raf){this.flingTimer=null;this.flingFrame=raf(step);}
    else{this.flingTimer=setTimeout(step,16);}
  },
  fling(){
    const v=this.vel;
    if(!v||Math.hypot(v.x,v.y)<0.32||!this.lastPt)return;
    this.stopFling();
    this.vel=v;
    let x=v.x,y=v.y,pt=this.lastPt,last=Date.now();
    const step=()=>{
      this.flingFrame=null;
      if(!this.view||!this.vel)return;
      // 环游已经接管镜头：惯性立刻退场，别和环游抢 target / 机位
      if(this.view.orbitOn)return;
      const now=Date.now();
      const dt=Math.min(48,Math.max(8,now-last)); // 真实间隔，夹住防跳帧
      last=now;
      const decay=Math.pow(.92,dt/16);            // 与帧率无关的指数衰减
      x*=decay;y*=decay;
      if(Math.hypot(x,y)<.05)return;
      const nx=pt.x+x*dt,ny=pt.y+y*dt;
      // 第 6 个参数 passive=true：惯性帧不是手指，不能停环游
      this.view.transform(pt,{x:nx,y:ny},1,0,0,true);
      pt={x:nx,y:ny};
      this.scheduleFling(step);
    };
    this.scheduleFling(step);
  },
  cancel(){this.walkTouch=false;this.prev=null;this.drag=true;}
});

// 长距离按五米取整，最后十米按米提示，避免未到达时显示零米。
function displayMeters(meters){
  return meters<=0 ? 0 : meters<10 ? Math.ceil(meters) : Math.round(meters/5)*5;
}
