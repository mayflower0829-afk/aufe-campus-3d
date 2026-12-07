const data=require('../../lib/data');
const routing=require('../../lib/routes');
const CampusView=require('../../lib/view');
const byId=new Map(data.buildings.map(b=>[b.id,b]));
const ROTATION_THRESHOLD=.055;
// 展开态先给分类入口：常用类型直接点，其余靠搜索
const CAT_GROUPS=[
  {k:'',label:'全部'},
  {k:'教学楼',label:'教学楼'},
  {k:'宿舍',label:'宿舍'},
  {k:'食堂',label:'食堂'},
  {k:'图书馆',label:'图书馆'},
  {k:'体育',label:'体育场馆',cats:['体育馆','田径场','篮球场','排球场','网球场','足球场','草坪']},
  {k:'景观',label:'景观',cats:['公园','湖','广场','雕塑']}
];
function inGroup(b,g){return !g.k||(g.cats?g.cats.includes(b.cat):b.cat===g.k);}

function matchScore(b,q){
  const name=key(b.name),id=key(b.id);
  if(name===q||id===q)return 0;
  if(name.startsWith(q)||id.startsWith(q))return 1;
  if(name.includes(q)||(b.tags||[]).some(tag=>key(tag).includes(q)))return 2;
  return 3;
}
function key(text){return String(text||'').toLowerCase().replace(/[\s、，,（）()·-]/g,'');}
function places(id){return data.buildings.filter(b=>b.campus===id).sort((a,b)=>a.name.localeCompare(b.name,'zh'));}
function gesture(touches,rect){
  const [first,second]=Array.from(touches).sort((a,b)=>(a.identifier??0)-(b.identifier??0));
  const position=t=>({x:t.x??(t.clientX-rect.left),y:t.y??(t.clientY-rect.top)});
  const a=position(first);
  if(!second)return {...a,span:0,angle:0,count:1};
  const b=position(second);
  return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,span:Math.hypot(a.x-b.x,a.y-b.y),angle:Math.atan2(b.y-a.y,b.x-a.x),count:2};
}
Page({
  data:{campus:'west',mode:'map',sheetHint:'',dragHint:'',dragging:false,dragY:0,dockHeight:176,autoHeight:false,gestureTip:"",recent:[],status:'正在绘制校园…',query:'',results:[],searchTotal:0,routeTotal:0,allCampuses:false,listAnchor:'finder-top-a',catGroups:CAT_GROUPS,catFilter:'',options:[],origin:0,end:0,selected:null,turns:[],step:0,summary:'',hint:'',pickSide:'',routeSide:'',routeQuery:'',routeMatches:[],editRoute:false,expanded:false},
  onLoad(){this.loadRecent();this.prepare('west');this.showGestureTip();},
  // 最近浏览：本地记住最近 4 个地点，收起态可直接回看
  loadRecent(){
    try{
      const ids=(wx.getStorageSync('campus3d.recent')||[]).filter(id=>byId.has(id)).slice(0,4);
      this.recentIds=ids;
      this.setData({recent:ids.map(id=>({id,name:byId.get(id).name}))});
    }catch(err){this.recentIds=[];this.setData({recent:[]});}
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
  noop(){},
  // 首次使用给一次手势提示，之后不再打扰
  showGestureTip(){
    try{
      if(wx.getStorageSync('campus3d.seenTip'))return;
      this.setData({gestureTip:'单指拖动 · 双指缩放或转动 · 双指上下拖动改视角'});
    }catch(err){}
  },
  dismissGestureTip(){
    if(!this.data.gestureTip)return;
    this.setData({gestureTip:""});
    try{wx.setStorageSync('campus3d.seenTip',1);}catch(err){}
  },
  onReady(){
    this.createSelectorQuery().select('#campus').fields({node:true,size:true,rect:true}).exec(rows=>{
      if(this.closed)return;
      try{
        const box=rows[0];
        this.canvasRect=box;
        const dpr=wx.getWindowInfo?wx.getWindowInfo().pixelRatio:wx.getSystemInfoSync().pixelRatio;
        this.view=new CampusView(box.node,box.width,box.height,dpr);
        this.stageW=Math.round(box.width);
        this.measureStage();
        this.loadCampus(this.data.campus);
      }catch(err){this.sceneError(err);}
    });
  },
  // 量一次舞台与工具条高度，后续抽屉动画按解析高度直接改画布，不再反复查询节点
  measureStage(){
    const q=this.createSelectorQuery();
    q.select('#stage').boundingClientRect();
    q.select('.map-toolbar').boundingClientRect();
    q.select('.grip').boundingClientRect();
    q.select('#dock').boundingClientRect();
    q.exec(([stage,bar,grip,dock])=>{
      if(!stage||!stage.height)return;
      this.stageH=Math.round(stage.height);
      this.toolbarH=bar?Math.round(bar.height):48;
      // 收起态高度直接量整个 dock，包含手柄、搜索入口和最近浏览
      const wi=(wx.getWindowInfo?wx.getWindowInfo():(wx.getSystemInfoSync?wx.getSystemInfoSync():{}))||{};
      this.safeBottom=wi.safeArea&&wi.windowHeight?Math.max(0,Math.round(wi.windowHeight-wi.safeArea.bottom)):0;
      if(grip&&dock&&dock.height>grip.height&&dock.height<400)this.peekH=Math.round(dock.height+this.safeBottom);
      else if(!this.peekH)this.peekH=Math.min(200,Math.max(150,Math.round(stage.height*0.24)));
      if(this.collapsed()&&!this.dockTimer)this.setData({dockHeight:this.peekH});
      if(this.view)this.resizeMap();
    });
  },
  loadCampus(id){
    this.setData({status:'正在绘制校园…'});
    if(this.view)this.view.onProgress=p=>{if(!this.closed)this.setData({status:'正在绘制校园 '+Math.round(p*100)+'%'});};
    this.view.load(id,()=>this.setData({status:''},()=>this.resizeMap()),err=>this.sceneError(err));
  },
  sceneError(err){console.error(err);if(this.view){this.view.dispose();this.view=null;}this.setData({status:'3D 画布暂不可用，可继续搜索和查看步行步骤'});},
  onUnload(){this.closed=true;if(this.view)this.view.dispose();},
  onResize(){this.resizeMap();},
  resizeMap(after){
    if(!this.view)return;
    const query=this.createSelectorQuery();
    query.select('#campus').boundingClientRect();
    query.select('#panel-scroll').boundingClientRect();
    query.select('#finder').boundingClientRect();
    query.exec(([rect,scroll,finder])=>{
      const panel=finder||scroll;
      if(!this.view||!rect||!rect.width||!rect.height)return;
      this.canvasRect=rect;
      const below=panel&&panel.height>0&&panel.top>=rect.bottom-1;
      this.view.resize(rect.width,rect.height,rect.height+(below?panel.height:0));
      if(typeof after==='function')after();
    });
  },
  prepare(id){
    this.items=places(id);this.route=null;this.legs=[];this.pinOptions=[];
    this.searchList=null;this.endpointList=null;
    this.setData({campus:id,options:['请选择地点',...this.items.map(b=>b.name+' · '+b.id)],origin:0,end:0,selected:null,turns:[],step:0,summary:'',hint:'',query:'',results:[],searchTotal:0,routeTotal:0,pickSide:'',routeSide:'',routeQuery:'',routeMatches:[],editRoute:false,expanded:false},()=>{
      this.setData({sheetHint:this.hintText()});
    });
  },
  switchTo(id){
    if(this.data.campus===id)return;
    this.prepare(id);if(this.view){try{this.loadCampus(id);}catch(err){this.sceneError(err);}}
  },
  campusTap(e){
    const id=e.currentTarget.dataset.id;
    if(this.data.campus===id)return;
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
    const updates={mode,routeSide:'',routeQuery:'',routeMatches:[],dragY:0,dragging:false};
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
      if(auto){
        // 介绍卡按内容撑开：量完抽屉实际高度再定画布
        this.createSelectorQuery().select('#dock').boundingClientRect().exec(([box])=>{
          let dockH=box&&box.height?Math.round(box.height):0;
          // 量不到或量飞了（首次渲染、动画中）时回落到半屏，避免把地图压没
          if(!dockH||dockH<150||dockH>(this.stageH||600)-160)dockH=Math.round((this.stageH||600)*0.5);
          if(this.view&&this.stageW&&this.stageH){
            const canvasH=Math.max(140,this.stageH-this.toolbarH-dockH);
            this.view.fitTo(this.stageW,canvasH);
            if(this.view.framing){this.view.centerProjection();this.view.fit();this.view.draw();}
          }
          if(typeof done==='function')done();
        });
        return;
      }
      if(this.view&&this.stageW&&this.stageH){
        const canvasH=Math.max(140,this.stageH-this.toolbarH-Math.round(target));
        this.view.fitTo(this.stageW,canvasH);
        if(this.view.framing){this.view.centerProjection();this.view.fit();this.view.draw();}
      }
      if(typeof done==='function')done();
    });
  },
  // 除收起态外，抽屉一律按内容高度；max-height 兜住长列表
  dockTarget(mode){
    return this.collapsed()?(this.peekH||120):0;
  },
  hintText(){
    const name=this.data.campus==='east'?'东校区':'西校区';
    return name+' · '+(this.items?this.items.length:0)+' 处地点 · 点楼看介绍';
  },
  collapsed(){return this.data.mode==='map'&&!this.data.pickSide&&!this.data.selected;},
  openSearch(){this.tab('search');},
  openRoute(){this.tab('route');},
  sheetToggle(){this.tab(this.collapsed()?(this.lastMode||'search'):'map');},
  sheetStart(e){
    const t=e.touches&&e.touches[0];
    if(!t)return;
    // 手柄上的展开/收起按钮自己处理点击，不进入拖拽判定，避免双触发闪烁
    if(e.currentTarget&&e.currentTarget.dataset&&e.currentTarget.dataset.grip==='btn'){
      this.sheetY=null;return;
    }
    this.sheetY=t.clientY;this.sheetT=Date.now();this.sheetRaw=0;this.sheetPeak=0;
    this.setData({dragging:true});
  },
  sheetMove(e){
    if(this.sheetY==null)return;
    const t=e.touches&&e.touches[0];
    if(!t)return;
    const dy=t.clientY-this.sheetY;
    this.sheetRaw=dy;
    // 只记录方向与力度，反馈写在手柄那一行（抽屉本体上移会钻进原生画布下面，看不见）
    if(Math.abs(dy)>Math.abs(this.sheetPeak))this.sheetPeak=dy;
    let next='';
    if(dy<-24)next=this.collapsed()?'松手展开找地点':'已展开';
    else if(dy>24)next='松手收起';
    if(next!==this.data.dragHint)this.setData({dragHint:next});
  },
  sheetEnd(){
    if(this.sheetY==null)return;
    const moved=this.sheetPeak||0;
    const fast=moved/Math.max(1,Date.now()-this.sheetT);
    this.sheetY=null;this.sheetRaw=0;this.sheetPeak=0;
    this.setData({dragging:false,dragHint:''});
    const wasCollapsed=this.collapsed();
    if(Math.abs(moved)<10){this.fire();this.sheetToggle();return;}
    if(wasCollapsed&&(moved<-36||fast<-0.4)){this.fire();this.tab(this.lastMode||'search');}
    else if(!wasCollapsed&&(moved>36||fast>0.4)){this.fire();this.tab('map');}
  },
  fire(){try{wx.vibrateShort&&wx.vibrateShort({type:'light'})}catch(err){}},
  tabTap(e){
    const mode=e.currentTarget.dataset.mode;
    if(mode===this.data.mode&&!this.data.routeSide)return;
    this.tab(mode);
  },
  searchData(query,allCampuses=this.data.allCampuses){
    const q=key(query);
    const cacheKey=this.data.campus+'|'+allCampuses+'|'+(this.data.catFilter||'')+'|'+q;
    if(this.searchList?.key!==cacheKey){
      let places=this.items;
      if(q){
        places=data.buildings.map(b=>({b,rank:matchScore(b,q)})).filter(result=>result.rank<3)
          .sort((a,b)=>a.rank-b.rank||Number(b.b.campus===this.data.campus)-Number(a.b.campus===this.data.campus))
          .map(result=>result.b);
      }else if(allCampuses){
        places=[...this.items,...data.buildings.filter(b=>b.campus!==this.data.campus)
          .sort((a,b)=>a.name.localeCompare(b.name,'zh'))];
      }
      const group=CAT_GROUPS.find(g=>g.k===(this.data.catFilter||''))||CAT_GROUPS[0];
      const rows=places.filter(b=>inGroup(b,group)).map(b=>({
        id:b.id,name:b.name,sub:(b.campus==='west'?'西校区':'东校区')+' · '+b.cat+' · '+b.id
      }));
      this.searchList={key:cacheKey,rows};
    }
    const {rows}=this.searchList;
    return {query,searchTotal:rows.length,results:rows};
  },
  search(query){
    this.setData({...this.searchData(query),listAnchor:this.nextListAnchor()});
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
    this.setData({allCampuses,...this.searchData('',allCampuses),listAnchor:this.nextListAnchor()});
  },
  finderInput(e){
    if(this.data.routeSide)this.typeEndpoint(e);
    else this.search(e.detail.value);
  },
  clearFinder(){
    if(this.data.routeSide)this.typeEndpoint({detail:{value:''}});
    else this.search('');
  },
  finderChoice(e){
    if(this.data.routeSide)this.applyEndpoint(e);
    else this.select(e.currentTarget.dataset.id);
  },
  select(id,focus=true){
    const b=byId.get(id);if(!b)return;
    this.recordRecent(id);
    this.switchTo(b.campus);
    const selected={id,name:b.name,desc:b.desc,cat:b.cat};
    this.setData({selected},()=>{
      this.tab('map',()=>{
      if(this.data.mode!=='map'||this.data.selected?.id!==id||!this.view||this.view.campus.id!==b.campus)return;
        this.view.model.state.selected=b;
        if(focus)this.view.focus(b);
        else this.view.queueDraw();
      });
    });
  },
  closeCard(){
    if(!this.data.selected)return;
    if(this.view?.model)this.view.model.state.selected=null;
    this.setData({selected:null},()=>this.resizeMap());
  },
  fromCard(e){
    const side=e.currentTarget.dataset.side;
    this.setData({[side]:1+this.items.findIndex(b=>b.id===this.data.selected.id),selected:null});
    this.tab('route');this.plan();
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
    const hitBuilding=byId.get(this.view.pick(x,y));
    const index=hitBuilding?this.items.indexOf(hitBuilding):-1;
    if(index>=0 && !['公园','广场','湖','田径场','停车场'].includes(hitBuilding.cat)){
      this.setData({[side]:index+1,pickSide:''});this.tab('route');this.plan();return;
    }
    const point=this.view.point(x,y);
    const graph=routing.walkingGraph(this.view.campus,this.items);
    const hit=point&&routing.nearestWalkingPoint(graph,point);
    if(!hit||hit.distance>10){this.setData({hint:'这一点离步道较远，请点在路面或楼栋上。'});return;}
    this.pinOptions.push({id:'pin-'+this.pinOptions.length,name:'地图选点',mapPin:hit});
    const pins=this.pinOptions.map(p=>p.name+' · '+(p.mapPin.edge.name||'步道'));
    this.setData({[side]:this.items.length+pins.length,pickSide:'',options:[...this.data.options.slice(0,this.items.length+1),...pins]});
    this.tab('route');this.plan();
  },
  openEndpoint(e){
    const side=e.currentTarget.dataset.side;
    if(side!=='origin'&&side!=='end')return;
    this.endpointList=null;
    this.setData({routeSide:side,...this.endpointData(''),listAnchor:this.nextListAnchor()},()=>this.resizeMap());
  },
  endpointData(query){
    const q=key(query);
    const cacheKey=this.data.campus+'|'+this.pinOptions.length+'|'+q;
    if(this.endpointList?.key!==cacheKey){
      const rows=[...this.items,...this.pinOptions].map((b,i)=>{
        const sub=b.mapPin?(b.mapPin.edge.name||'步道'):[b.cat,b.id].join(' · ');
        const rank=q?Math.min(matchScore(b,q),key(sub).includes(q)?2:3):0;
        return {id:b.id,index:i+1,name:b.name,sub,rank};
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
  cancelEndpoint(){this.setData({routeSide:'',routeQuery:'',routeMatches:[]},()=>this.resizeMap());},
  applyEndpoint(e){
    const side=this.data.routeSide,index=Number(e.currentTarget.dataset.index);
    if(!['origin','end'].includes(side)||!this.data.routeMatches.some(r=>r.index===index))return;
    this.setData({[side]:index,routeSide:'',routeQuery:'',routeMatches:[]});
    this.plan();this.resizeMap();
  },
  swap(){this.setData({origin:this.data.end,end:this.data.origin});this.plan();},
  toggleRouteEdit(){
    this.setData({editRoute:!this.data.editRoute,expanded:false},()=>this.resizeMap());
  },
  nextStep(){
    if(!this.route)return;
    if(this.data.step+1===this.legs.length){this.stop();return;}
    this.showStep(this.data.step+1);
  },
  plan(){
    this.route=null;this.legs=[];if(this.view){this.view.clearRoute();this.view.draw();}
    this.setData({turns:[],step:0,summary:'',hint:'',expanded:false});
    const all=[...this.items,...this.pinOptions];
    const a=all[this.data.origin-1],b=all[this.data.end-1];if(!a||!b)return;
    const c=data.school.campuses.find(c=>c.id===this.data.campus);
    const route=routing.findWalkingRoute(routing.walkingGraph(c,this.items),a,b);
    if(!route||route.distance<1){this.setData({hint:route?'起终点位于同一处步道。':'两处之间暂无可用路线。'});return;}
    const via=byId.get(b.detail&&b.detail.routeVia);
    this.legs=routing.walkingDirections(route,{...b,approachName:via&&via.name});
    this.route=route;
    this.setData({selected:null,editRoute:false,turns:this.legs.map(s=>s.text),summary:a.name+' → '+b.name+' · 约 '+Math.max(1,Math.round(route.distance/5)*5)+' 米'},()=>{
      this.resizeMap(()=>{
        if(this.route!==route)return;
        this.view.showRoute(route);
        this.view.step(route,this.legs[this.data.step]);
      });
    });
  },
  showStep(step){if(!this.route)return;this.setData({step});if(this.view)this.view.step(this.route,this.legs[step]);},
  advance(e){this.showStep(Math.min(this.legs.length-1,Math.max(0,this.data.step+Number(e.currentTarget.dataset.dir))));},
  showAll(){this.setData({expanded:!this.data.expanded},()=>this.resizeMap());},
  jump(e){
    const index=Number(e.currentTarget.dataset.index);
    this.setData({expanded:false},()=>{
      this.showStep(index);
      this.resizeMap(()=>{
        const leg=this.legs[index];
        if(this.route&&leg)this.view.frame(this.route.points.slice(leg.from,leg.to+1));
      });
    });
  },
  overview(){if(this.view&&this.route)this.view.frame(this.route.points);},
  stop(){
    this.pinOptions=[];
    this.setData({origin:0,end:0,editRoute:false,options:this.data.options.slice(0,this.items.length+1)});
    this.plan();this.tab('map');
  },
  zoomMap(e){if(this.view)this.view.zoom(Number(e.currentTarget.dataset.ratio));},
  home(){if(this.view)this.view.home();this.setData({selected:null},()=>this.resizeMap());},
  resetTwist(){this.twistTravel=0;this.rotatingGesture=false;},
  start(e){
    if(!this.view||!e.touches.length)return;
    this.dismissGestureTip();
    if(this.flingTimer){clearTimeout(this.flingTimer);this.flingTimer=null;}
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
    if(this.view&&this.prev&&!this.drag){
      const {x,y}=this.prev;
      if(this.data.pickSide)this.pickRoute(x,y);
      else{
        const id=this.view.pick(x,y);
        const now=Date.now();
        // 空白处双击回到全景，给"转晕了"一个出口
        const dbl=id==null&&this.lastTapAt&&now-this.lastTapAt<280&&Math.hypot(x-this.lastTapX,y-this.lastTapY)<28;
        if(dbl){this.lastTapAt=0;this.home();return;}
        this.lastTapAt=now;this.lastTapX=x;this.lastTapY=y;
        if(id&&id!==this.data.selected?.id)this.select(id,false);
        else if(!id&&this.data.mode==='map')this.closeCard();
      }
    }
    if(this.drag)this.fling();
    this.prev=null;
  },
  // 松手后的惯性：按最后速度继续滑，指数衰减，撞到边界由 limitCamera 兜住
  fling(){
    const v=this.vel;
    if(!v||Math.hypot(v.x,v.y)<0.32||!this.lastPt)return;
    if(this.flingTimer)clearTimeout(this.flingTimer);
    let x=v.x,y=v.y,pt=this.lastPt;
    const step=()=>{
      x*=.92;y*=.92;
      if(Math.hypot(x,y)<.05){this.flingTimer=null;return;}
      const nx=pt.x+x*16,ny=pt.y+y*16;
      if(!this.view){this.flingTimer=null;return;}
      this.view.transform(pt,{x:nx,y:ny},1,0);
      pt={x:nx,y:ny};
      this.flingTimer=setTimeout(step,16);
    };
    this.flingTimer=setTimeout(step,16);
  },
  cancel(){this.prev=null;this.drag=true;}
});
