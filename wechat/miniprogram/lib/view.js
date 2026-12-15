const THREE=require('./three');
const {makeCanvas,canvasTexture}=require('./textures');
const buildScene=require('./model');
const {school,buildings}=require('./data');
const campuses=school.campuses;
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
function release(root){
  if(!root)return;
  const geometries=new Set(),materials=new Set(),textures=new Set();
  root.traverse(o=>{
    if(o.geometry&&!o.isSprite)geometries.add(o.geometry);
    if(o.material)for(const m of [].concat(o.material))materials.add(m);
  });
  for(const m of materials){for(const v of Object.values(m))if(v&&v.isTexture)textures.add(v);m.dispose();}
  for(const g of geometries)g.dispose();
  for(const t of textures)t.dispose();
  if(root.parent)root.parent.remove(root);
}
class CampusView{
  constructor(canvas,width,height,dpr){
    const context=canvas.getContext('webgl',{alpha:false,antialias:false,depth:true});
    if(!context)throw Error('设备无法启动 WebGL');
    // 微信画布的事件由页面转发。Three.js 的尺寸写入直接作用于原画布。
    const surface={
      get width(){return canvas.width},set width(v){canvas.width=v},
      get height(){return canvas.height},set height(v){canvas.height=v},
      addEventListener(){},removeEventListener(){}
    };
    this.renderer=new THREE.WebGLRenderer({canvas:surface,context});
    // 像素比按设备给（上限 2），帧耗时超预算时逐档退，兼顾清晰度和流畅度。
    this.maxDpr=Math.min(dpr||1,2);this.dpr=this.maxDpr;
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.outputEncoding=THREE.sRGBEncoding;
    this.camera=new THREE.PerspectiveCamera(44,1,3,4400);
    this.scene=new THREE.Scene();this.scene.background=new THREE.Color('#e9f3f2');
    this.hemi=new THREE.HemisphereLight(0xfff9ef,0x84947a,.92);this.scene.add(this.hemi);
    this.sun=new THREE.DirectionalLight(0xffefce,1.05);this.sun.position.set(-230,440,180);this.scene.add(this.sun);
    // 昼夜状态：与网页版一致的渐变过渡，夜色由 emissiveMap 点亮窗户和路灯
    this.night=false;this.nightT=0;this.nightTimer=null;
    this.dayBg=new THREE.Color('#e9f3f2');this.nightBg=new THREE.Color('#17293d');
    this.dayHemi=new THREE.Color('#fff9ef');this.nightHemi=new THREE.Color('#5e7ea8');
    this.dayGround=new THREE.Color('#84947a');this.nightGround=new THREE.Color('#1a2530');
    this.daySun=new THREE.Color('#ffefce');this.nightSun=new THREE.Color('#9fb6d8');
    this.dayLamp=new THREE.Color('#c8d2cc');this.nightLamp=new THREE.Color('#ffdf9e');
    this.dayLampEmissive=new THREE.Color('#000000');this.nightLampEmissive=new THREE.Color('#ffcf70');
    this.target=new THREE.Vector3();this.ray=new THREE.Raycaster();
    // 机位是否已在本帧更新过：transform 已经算过就不必在 draw 里再算一遍，
    // 拖拽时每帧能省掉一次 lookAt + 矩阵求逆，低端机掉帧主要来自这里。
    this.camFresh=false;
    // 环游状态显式初始化：不给默认值的话 stopOrbit 的 `if(!this.orbitOn)` 靠 undefined 兜底，
    // 外部（页面 / 回归用例）读 orbitOn 会拿到 undefined 而不是 false。
    this.orbitGeneration=null;this.orbitOn=false;this.orbitSpeed=1;this.orbitDir=1;this.orbitTimer=null;this.orbitLast=null;
    this.ground=new THREE.Plane(new THREE.Vector3(0,1,0),0);
    this.requestFrame=canvas.requestAnimationFrame?.bind(canvas);
    this.cancelFrame=canvas.cancelAnimationFrame?.bind(canvas);
    this.resize(width,height);
  }
  resize(w,h,fullHeight=h){
    if(!(w>0&&h>0))return;
    w=Math.round(w);h=Math.round(h);fullHeight=Math.max(h,Math.round(fullHeight));
    const widthChanged=this.width!==w;
    // 容差吸收面板测量抖动：只有宽度变化或整幅高度明显变化才重建缓冲区，否则一改布局就整屏闪一下。
    const baseChanged=widthChanged||Math.abs((this.fullHeight??0)-fullHeight)>6;
    if(!baseChanged&&this.height===h)return;
    this.width=w;this.height=h;this.fullHeight=fullHeight;
    if(baseChanged)this.cropTop=0;
    this.updateProjection();
    // 面板开合只改投影裁切。缓冲区只在旋转屏幕等基准尺寸变化时重建。
    if(baseChanged)this.renderer.setSize(w,fullHeight,false);
    // 重新取景只在宽度（横竖屏）变化时做；面板开合不重设机位，否则画面会跳一下。
    if(widthChanged&&this.framing){this.centerProjection();this.fit();}
    if(this.model)this.draw();
  }
  // 抽屉动画期间降到 1 倍像素比重建，减少每帧分配；结束后恢复设备像素比
  fastMode(on){
    const target=on?1:this.dpr;
    if(this.renderer.getPixelRatio()===target)return;
    this.renderer.setPixelRatio(target);
    this.renderer.setSize(this.width,this.fullHeight,false);
    if(this.model)this.renderer.render(this.scene,this.camera);
  }
  // 抽屉动画期间用：缓冲区与可见区域严格等比，避免画布被拉伸变形
  // render=false：只改缓冲区与投影，由调用方随后统一重绘一次（避免同一帧画两遍）
  fitTo(w,h,render=true){
    if(!(w>0&&h>0))return false;
    w=Math.round(w);h=Math.round(h);
    if(this.width===w&&this.height===h&&this.baseFull===h)return false;
    this.width=w;this.height=h;this.baseFull=h;this.fullHeight=h;this.cropTop=0;
    this.updateProjection();
    this.renderer.setSize(w,h,false);
    if(this.model){this.limitCamera();this.positionCamera();if(render)this.renderer.render(this.scene,this.camera);}
    return true;
  }
  updateProjection(){
    this.sizeDemoMarker();
    this.cropTop=clamp(this.cropTop||0,0,this.fullHeight-this.height);
    this.camera.setViewOffset(this.width,this.fullHeight,0,this.cropTop,this.width,this.height);
  }
  centerProjection(){
    this.cropTop=(this.fullHeight-this.height)/2;
    this.updateProjection();
  }
  load(id,onReady,onError){
    clearTimeout(this.buildTimer);
    clearTimeout(this.labelTimer);
    this.labelTimer=null;
    // 上一校区没跑完的视角缓动会继续改 pitch/distance，把新校区的取景拉偏
    this.cancelTween();
    this.clearRoute();
    this.pendingFocus=null;
    this.campus=campuses.find(c=>c.id===id);
    const places=buildings.filter(b=>b.campus===id);
    const roofs=places.flatMap(b=>[b.h,...(b.detail?.parts||[]).map(p=>(p.base||0)+p.h)]);
    this.highestRoof=Math.max(...roofs);
    this.safeEyeHeight=this.highestRoof+13;

    // 校区缓存：每次切校区全量重建要 380ms+。构建过的校区保留其 group 与 state，
    // 切回时只做场景节点的摘挂，跳过 build，切换瞬间完成。state 是 buildScene 的闭包，
    // 两个校区各自独立，缓存安全。
    if(!this.campusCache)this.campusCache=new Map();
    const cached=this.campusCache.get(id);
    if(cached){
      if(this.model){
        if(this.model.state)this.model.state.selected=null;
        if(this.model.setSelected)this.model.setSelected(null);
        if(this.model.group.parent)this.model.group.parent.remove(this.model.group);
        // 上一轮建园被打断时 this.loading 仍为 true，这个模型是半成品：
        // 既不能进缓存（切回会得到残缺地图），也必须释放（否则泄漏整场景资源）
        if(this.loading){release(this.model.group);this.model=null;}
      }
      this.model=cached;
      if(this.model.state){this.model.state.selected=null;this.model.state.labelsOn=this.labelsOn!==false;}
      if(this.model.setSelected)this.model.setSelected(null);
      if(!this.model.group.parent)this.scene.add(this.model.group);
      this.loading=false;
      this.applyNight();
      this.placeHome();
      this.draw();
      onReady?.();
      return;
    }
    // 首次构建：完整的上一个校区摘下缓存（不释放），半成品则直接释放
    if(this.model){
      if(this.model.state)this.model.state.selected=null; // 清掉旧校区高亮，切回时不残留
      if(this.model.setSelected)this.model.setSelected(null);
      if(this.model.group.parent)this.model.group.parent.remove(this.model.group);
      if(this.loading){release(this.model.group);this.model=null;}
      else this.campusCache.set(this.model.campusId,this.model);
    }
    this.model=buildScene(this.campus,this.renderer,this.scene,this.camera);
    this.model.campusId=id;
    this.model.state.labelsOn=this.labelsOn!==false;
    this.loading=true;
    const model=this.model;
    let lastPreview=0,lastReport=0,step=0;
    const total=places.length+6;
    const batch=()=>{
      if(this.model!==model)return;
      try{
        // 建园是一次性加载，给每批更长预算，少让出主线程；真机上 setTimeout 调度本身很贵。
        const until=Date.now()+12;
        let done=false;
        do {
          done=model.build.next().done;
          step++;
        } while(!done&&Date.now()<until);
        // setData 跨线程，进度按时间节流而不是按建筑数，避免几十次无谓重渲染
        const now=Date.now();
        if(this.onProgress&&(done||now-lastReport>260)){
          lastReport=now;this.onProgress(Math.min(.99,step/total));
        }
        if(done){
          this.loading=false;
          // 构建完成的校区入缓存，下次切回可瞬时复用
          this.campusCache.set(id,model);
          // 切换校区后新建的材质没有继承夜色，按当前进度补一次
          this.applyNight();
          if(this.pendingFocus){const b=this.pendingFocus;this.pendingFocus=null;this.focus(b);}
          else this.draw();
          onReady?.();
          return;
        }
        // 建园期间低频预览：每次全场景渲染在手机上都很贵，进度条已经能反馈推进
        if(!lastPreview||Date.now()-lastPreview>280){lastPreview=Date.now();this.draw();}
        this.buildTimer=setTimeout(batch,4);
      }catch(err){this.loading=false;onError?.(err);}
    };
    this.placeHome();
    this.buildTimer=setTimeout(batch,20);
  }
  home(){this.setView('home');}
  // 视角预设：全景 / 45° / 俯视 / 贴地。
  // pitch 是"与竖直方向的夹角"：0 为正俯视，π/2 为平视。transform 里限制在 .06~1.15，
  // 所以"贴地"取 1.15（最低可用低角），"俯视"取 .06（近正俯视）。
  setView(preset){
    if(!this.campus)return;
    const [w,h]=this.campus.size;
    const from={pitch:this.pitch,distance:this.distance,tx:this.target.x,ty:this.target.y,tz:this.target.z};
    let pitch=.34;
    if(preset==='top')pitch=.06;
    else if(preset==='angle')pitch=.785;
    else if(preset==='ground')pitch=1.15;
    this.framing={width:w,depth:h,padding:.92};
    this.target.set(0,0,0);this.angle=0;this.pitch=pitch;
    this.centerProjection();this.fit();
    // 贴地：先给一个偏近的距离，交给 limitCamera 顶到"最低不穿楼"的那一档
    if(preset==='ground')this.distance=Math.max(this.distance*.45,28);
    this.limitCamera();
    const to={pitch:this.pitch,distance:this.distance,tx:0,ty:0,tz:0};
    // 从当前机位缓动过去，避免"瞬移"带来的方向感丢失
    this.tween={from,to,start:Date.now(),ms:320};
    this.pitch=from.pitch;this.distance=from.distance;
    this.target.set(from.tx,from.ty,from.tz);
    this.camFresh=false;
    this.stepTween();
  }
  stepTween(){
    const tw=this.tween;
    if(!tw)return;
    const k=clamp((Date.now()-tw.start)/tw.ms,0,1);
    const e=k<.5?2*k*k:1-Math.pow(-2*k+2,2)/2;
    const f=tw.from,t=tw.to;
    this.pitch=f.pitch+(t.pitch-f.pitch)*e;
    this.distance=f.distance+(t.distance-f.distance)*e;
    this.target.set(f.tx+(t.tx-f.tx)*e,f.ty+(t.ty-f.ty)*e,f.tz+(t.tz-f.tz)*e);
    this.camFresh=false;
    this.draw();
    if(k<1){this.tweenTimer=setTimeout(()=>this.stepTween(),16);}
    else{this.tween=null;clearTimeout(this.tweenTimer);this.tweenTimer=null;}
  }
  cancelTween(){
    if(!this.tween)return;
    this.tween=null;clearTimeout(this.tweenTimer);this.tweenTimer=null;
  }
  // 自动环游：相机绕校园中心匀速转一圈。30fps 足够顺，比 60fps 省一半渲染；
  // 只在建园完成后转，任何手势 / 选中建筑都会立刻接管（stopOrbit）。
  // dir：1 = 逆时针（默认，历史行为），-1 = 顺时针。只影响角度增量符号，不重启镜头。
  setOrbit(on, speedMul, dir){
    // 已在环游时只更新倍速/方向（下一帧生效），不重启镜头，避免画面一顿
    if(speedMul!=null)this.orbitSpeed=speedMul;
    if(dir!=null)this.orbitDir=dir<0?-1:1;
    const next=Boolean(on);
    if(this.orbitOn===next)return;
    this.orbitGeneration=next?{}:null;
    this.orbitOn=next;
    clearTimeout(this.orbitTimer);this.orbitTimer=null;
    this.orbitLast=null;
    if(!next)return;
    // 定时器 ID 可能复用。每次开启独立一代，每个回调只消费一次。
    const generation=this.orbitGeneration;
    const arm=()=>{
      if(this.orbitGeneration!==generation||!this.orbitOn)return;
      let consumed=false;
      this.orbitTimer=setTimeout(()=>{
        if(consumed||this.orbitGeneration!==generation||!this.orbitOn)return;
        consumed=true;
        tick();
      },33);
    };
    const tick=()=>{
      this.orbitTimer=null;
      if(!this.loading&&this.model){
        this.cancelTween();
        // 增量按真实 delta 折算（与 1.1.4 惯性同一套思路）：定时器被系统节流、
        // 或主线程忙于建园/贴图时，一圈耗时仍按墙钟走，不会「设备越慢转得越慢」。
        // 回拨时停一帧并重新计时，后台恢复时最多推进 120ms。
        const now=Date.now();
        const dt=this.orbitLast==null?33:Math.max(0,Math.min(120,now-this.orbitLast));
        this.orbitLast=now;
        this.angle+=.0042*(dt/33)*(this.orbitSpeed||1)*(this.orbitDir||1);
        this.camFresh=false;
        this.draw();
      }
      arm();
    };
    arm();
  }
  stopOrbit(){
    if(!this.orbitOn)return;
    this.setOrbit(false);
    if(this.onOrbitStop)this.onOrbitStop();
  }
  placeHome(){
    const [w,h]=this.campus.size;
    this.target.set(0,0,0);this.angle=0;this.pitch=.34;
    this.framing={width:w,depth:h,padding:.92};
    this.centerProjection();this.fit();
  }
  fit(){
    const {width,depth,padding}=this.framing;
    const halfFov=Math.tan(this.camera.fov*Math.PI/360);
    const nearEdge=depth/2*Math.sin(this.pitch);
    const horizontal=width/2/(halfFov*this.camera.aspect);
    const vertical=depth/2*Math.cos(this.pitch)/(halfFov*this.height/this.fullHeight);
    // padding<1 是"再贴近一点"的意图，但近边外扩(nearEdge)很小时会真的把画面压出界
    // （俯视档 pitch≈0 时最明显，左右各被切掉一条）。所以横向/纵向各自留 2% 硬下限。
    this.distance=Math.max((Math.max(horizontal,vertical)+nearEdge)*padding,horizontal*1.02,vertical*1.02);
  }
  limitCamera(){
    if(this.walkMarker)return;
    const [w,h]=this.campus.size;
    this.target.x=clamp(this.target.x,-w*.55,w*.55);
    this.target.z=clamp(this.target.z,-h*.55,h*.55);
    const minDistance=Math.max(28,(this.safeEyeHeight-this.target.y)/Math.cos(this.pitch));
    const maxDistance=Math.min(4800,Math.max(w,h)*3.0/Math.min(1,this.camera.aspect));
    this.distance=clamp(this.distance,minDistance,maxDistance);
  }
  positionCamera(){
    const r=this.distance*Math.sin(this.pitch);
    this.camera.position.set(this.target.x+r*Math.sin(this.angle),this.target.y+this.distance*Math.cos(this.pitch),this.target.z+r*Math.cos(this.angle));
    this.camera.lookAt(this.target);this.camera.updateMatrixWorld();
    // 近裁剪面同时受视线高度和到目标的距离约束，避免贴脸的建筑被切掉。
    const near=this.walkMarker ? 0.35 : clamp(Math.min((this.camera.position.y-(this.highestRoof||0))*.32,this.distance*.12),3,40);
    const far=Math.min(5900,this.distance+1600);
    if(this.camera.near!==near||this.camera.far!==far){
      this.camera.near=near;this.camera.far=far;
      this.camera.updateProjectionMatrix();
    }
    this.camFresh=true;
  }
  draw(){
    // transform 里为了算手指下的地面点已经摆过机位，这里直接复用，避免同一帧摆两次
    if(!this.camFresh){this.limitCamera();this.positionCamera();}
    this.camFresh=false;
    const animating=this.stepNight();
    const gesture=Date.now()<(this.gestureUntil||0);
    // 手势期间冻结标签：127 个 sprite 逐个 project 在低端机上是实打实的开销，
    // 手指还按着屏幕时标签也看不清，等松手再一次性算完（见 gestureUntil 延时重绘）。
    const holdLabels=this.walkMotion&&Date.now()<(this.walkLabelTime||0);
    if(this.walkMotion&&!holdLabels)this.walkLabelTime=Date.now()+120;
    const remaining=this.model.updateLabels(this.loading?0:3,this.width,this.height,!!holdLabels||gesture&&!this.loading);
    const t0=Date.now();
    this.renderer.render(this.scene,this.camera);
    // 建园阶段不调分辨率：自适应触发的重建会额外渲染一整帧，反而拖慢加载
    if(!this.loading&&!this.walkMarker)this.adapt(Date.now()-t0);
    if(animating&&!this.nightTimer){
      this.nightTimer=setTimeout(()=>{this.nightTimer=null;this.queueDraw();},40);
    }
    if(remaining&&!this.loading)this.scheduleLabelFill(Math.max(0,(this.gestureUntil||0)-Date.now()));
  }
  // 标签贴图分批补齐：每批只算标签、不渲染，全部补完再重绘一次。
  // 原来的做法是每批都整屏重绘（实测 8 批 = 8 次渲染、约 490ms 才补完），
  // 中间那些帧画面并没有别的变化，纯属白渲染。
  // 批间隔取 0：单批仍只做 3 张贴图（保证不出现长卡顿），但不再空等 24ms，
  // 实测补齐耗时约 250ms → 60ms（见 probe-labelfill）。
  scheduleLabelFill(delay){
    if(this.labelTimer!=null)return;
    this.labelTimer=setTimeout(()=>{
      this.labelTimer=null;
      if(!this.model||this.loading)return;
      // 手势与巡航期间标签必须冻结（见 draw 的 holdLabels），不能在这里自己算
      if(this.walkMotion||Date.now()<(this.gestureUntil||0)){this.queueDraw();return;}
      if(this.model.updateLabels(3,this.width,this.height,false))this.scheduleLabelFill(0);
      else this.queueDraw();
    },delay);
  }
  setNight(on){
    const next=Boolean(on);
    if(this.night===next)return;
    this.night=next;this.nightLast=0;this.queueDraw();
  }
  stepNight(){
    const target=this.night?1:0;
    if(Math.abs(this.nightT-target)<.004){
      if(this.nightT!==target){this.nightT=target;this.applyNight();}
      // 夜色到位但亮窗纹理还没转完：继续驱动动画链，每帧转一批
      if(target===1&&this.glowLeft>0)this.glowLeft=this.convertGlows();
      return target===1&&this.glowLeft>0;
    }
    const now=Date.now(),dt=this.nightLast?Math.min(64,now-this.nightLast):16;
    this.nightLast=now;
    this.nightT+=(target-this.nightT)*Math.min(1,dt/240);
    this.applyNight();
    return true;
  }
  // 亮窗发光图首次入夜才转成纹理。65 张一起转会把第一帧卡住（实测 82ms），
  // 改为每帧限时转换、窗户逐批亮起；转完之前这些材质的 emissiveIntensity 保持 0，
  // 避免没有贴图时整面墙一起发白。
  convertGlows(){
    const mats=this.model&&this.model.state&&this.model.state.windowMats;
    if(!mats)return 0;
    const until=Date.now()+5;
    let left=0;
    for(const m of mats){
      if(m.userData.glowReady)continue;
      if(!m.userData.glowCanvas){m.userData.glowReady=true;continue;}
      if(left||Date.now()>=until){left++;continue;}
      m.emissiveMap=canvasTexture(m.userData.glowCanvas,[1,1],64);
      m.userData.glowReady=true;m.needsUpdate=true;
    }
    return left;
  }
  applyNight(){
    const t=this.nightT;
    this.scene.background.copy(this.dayBg).lerp(this.nightBg,t);
    this.hemi.color.copy(this.dayHemi).lerp(this.nightHemi,t);
    this.hemi.groundColor.copy(this.dayGround).lerp(this.nightGround,t);
    this.hemi.intensity=.92-t*.18;
    this.sun.color.copy(this.daySun).lerp(this.nightSun,t);
    this.sun.intensity=1.05-t*.5;
    const state=this.model?.state;
    if(!state)return;
    // 首次入夜才把亮窗画布分批转成纹理，白天建园不必付这份开销
    if(t>.001)this.glowLeft=this.convertGlows();
    for(const m of state.windowMats){
      const ready=!m.userData.glowCanvas||m.userData.glowReady;
      m.emissiveIntensity=ready?t*2.4:0;
    }
    for(const m of state.lampMats){
      m.color.copy(this.dayLamp).lerp(this.nightLamp,t);
      if(m.emissive){m.emissive.copy(this.dayLampEmissive).lerp(this.nightLampEmissive,t);m.emissiveIntensity=t*1.6;}
    }
  }
  // 帧耗时滑动平均：持续超 24 ms 就降一档像素比，长期富余再升回去。
  adapt(cost){
    this.costAvg=this.costAvg==null?cost:this.costAvg*.8+cost*.2;
    const now=Date.now();
    if(now-(this.lastAdapt||0)<420)return;
    if(this.costAvg>24&&this.dpr>1.2){this.lastAdapt=now;this.dpr=Math.max(1.2,this.dpr-.25);this.applyDpr();}
    else if(this.costAvg<9&&this.dpr<this.maxDpr){this.lastAdapt=now;this.dpr=Math.min(this.maxDpr,this.dpr+.25);this.applyDpr();}
  }
  applyDpr(){
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setSize(this.width,this.fullHeight,false);
    this.renderer.render(this.scene,this.camera);
  }
  queueDraw(){
    if(!this.requestFrame){this.draw();return;}
    if(this.frameId!=null)return;
    this.frameId=this.requestFrame(()=>{
      this.frameId=null;
      if(!this.model)return;
      const reset=this.walkReset;
      if(reset&&this.walkMarker){
        const t=clamp((Date.now()-reset.start)/320,0,1);
        const left=1-t*t*(3-2*t);
        const camera=this.walkCamera;
        camera.yaw=reset.yaw*left;
        camera.range=23.32+(reset.range-23.32)*left;
        camera.tilt=1.03+(reset.tilt-1.03)*left;
        this.positionWalk(this.walkMarker.pointAt(this.walkAt),0,true);
        if(t<1)this.queueDraw();else this.walkReset=null;
      }
      const move=this.walkMotion;
      if(move){
        const now=Date.now();
        const elapsed=now-move.last;
        if(elapsed<12&&elapsed>=0){this.queueDraw();return;}
        const t=clamp((now-move.start)/move.duration,0,1);
        const at=move.from+(move.to-move.from)*t;
        move.last=now;
        // 转向跟随实际推进距离，倍速切换不改变同一路口的镜头轨迹。掉帧后限制单帧转角。
        const travelMs=(at-this.walkAt)*1000/15;
        this.placeWalk(this.walkMarker,at,this.walkMarker.pointAt(at),clamp(travelMs,0,80));
        if(t>=1)this.walkMotion=null;
        else this.queueDraw();
      }
      this.draw();
    });
  }
  // dPitch: 双指上下拖动调整俯仰，实现真正的多方位 3D 视角
  // passive: 惯性帧（松手后的 fling）驱动，不是用户手指在按。
  // 惯性帧绝不能调 stopOrbit：否则用户拖一下再点「环游」，残留的 ~50 帧惯性
  // 每帧都会把刚开的环游立刻关掉（表现为 orbitOn=true 但 angle 一直不推进）。
  transform(from,to,ratio=1,twist=0,dPitch=0,passive=false){
    if(!this.model||!Number.isFinite(ratio)||ratio<=0||!Number.isFinite(twist))return;
    this.cancelTween();
    if(!passive)this.stopOrbit();
    const anchor=this.groundAt(from.x,from.y);
    this.framing=null;
    this.gestureUntil=Date.now()+170;
    this.distance/=ratio;
    // 手势角度从屏幕右方起算，顺时针为正。地面也应沿同一方向转动。
    this.angle+=twist;
    if(dPitch)this.pitch=clamp(this.pitch+dPitch,.06,1.15);
    this.limitCamera();this.positionCamera();
    const underFinger=anchor&&this.groundAt(to.x,to.y);
    if(underFinger){
      this.target.x+=anchor.x-underFinger.x;
      this.target.z+=anchor.z-underFinger.z;
      this.limitCamera();this.positionCamera();
    }
    this.queueDraw();
  }
  zoom(ratio){
    const center={x:this.width/2,y:this.height/2};
    this.transform(center,center,ratio);
  }
  groundAt(x,y){
    this.ray.setFromCamera({x:2*x/this.width-1,y:1-2*y/this.height},this.camera);
    return this.ray.ray.intersectPlane(this.ground,new THREE.Vector3());
  }
  point(x,y){
    const hit=this.groundAt(x,y);
    return hit?[hit.x,hit.z]:null;
  }
  pick(x,y){
    // 先按标签屏幕矩形判定：点名字也能选中，手指不必落在楼体上
    const items=this.model.group.userData.labels;
    for(const it of items){
      const r=it.sprite.userData&&it.sprite.userData.pick;
      if(it.sprite.visible&&r&&x>=r.l&&x<=r.r&&y>=r.t&&y<=r.m)return it.b.id;
    }
    this.ray.setFromCamera({x:2*x/this.width-1,y:1-2*y/this.height},this.camera);
    const objects=this.model.group.userData;
    const labels=objects.labels.map(item=>item.sprite).filter(s=>s.visible);
    const hit=this.ray.intersectObjects(labels,false)[0]||this.ray.intersectObjects(objects.pickMeshes,false)[0];
    if(hit&&hit.object.userData.bid)return hit.object.userData.bid;
    // 真机上手指粗，精确射线常落在楼体外的空隙。邻近标签兜底：
    // 取触点 14px 内最近的可见标签，让"差一点点到"也能选中。
    let best=null,bestD=196;
    for(const it of items){
      if(!it.sprite.visible)continue;
      const r=it.sprite.userData&&it.sprite.userData.pick;
      let dx=0,dy=0;
      if(r){
        dx=Math.max(r.l-x,0,x-r.r); dy=Math.max(r.t-y,0,y-r.m);
      }else{
        const q=it.sprite.position.clone().project(this.camera);
        dx=(q.x*0.5+0.5)*this.width-x; dy=(-q.y*0.5+0.5)*this.height-y;
      }
      const d2=dx*dx+dy*dy;
      if(d2<bestD){bestD=d2;best=it.b.id;}
    }
    return best;
  }
  focus(b){
    const model=this.model.state.buildingObjs[b.id];
    if(!model){if(this.loading)this.pendingFocus=b;return;}
    this.cancelTween();
    this.stopOrbit();
    this.framing=null;this.centerProjection();
    if(b.detail&&b.detail.approachView){
      const view=b.detail.approachView;
      const target=model.localToWorld(new THREE.Vector3(...view.target));
      const offset=model.localToWorld(new THREE.Vector3(...view.position)).sub(target);
      this.target.copy(target);this.distance=offset.length()*Math.max(1,.95/this.camera.aspect);
      this.angle=Math.atan2(offset.x,offset.z);this.pitch=clamp(Math.acos(offset.y/offset.length()),.025,.98);
    }else{
      this.target.set(b.x,Math.min(b.h/2,16),b.z);this.pitch=.85;
      this.distance=Math.max(65,Math.max(b.w/this.camera.aspect,b.d,b.h)*1.8);
    }
    this.draw();
  }
  focusSelection(b){
    this.cancelTween();
    this.stopOrbit();
    this.framing=null;
    this.centerProjection();
    const from={pitch:this.pitch,distance:this.distance,tx:this.target.x,ty:this.target.y,tz:this.target.z};
    const span=Math.max(b.w/Math.min(1,this.camera.aspect),b.d,b.h);
    this.target.set(b.x,Math.min(b.h/2,16),b.z);
    this.distance=Math.min(from.distance,Math.max(210,span*3.4));
    this.limitCamera();
    const to={pitch:this.pitch,distance:this.distance,tx:this.target.x,ty:this.target.y,tz:this.target.z};
    this.target.set(from.tx,from.ty,from.tz);
    this.distance=from.distance;
    this.tween={from,to,start:Date.now(),ms:260};
    this.stepTween();
  }
  // A fixed-size play badge marks the offline simulation, not a GPS fix.
  // Its sole owner is the route overlay, never a cached campus model.
  setDemoMarker(point){
    if(!this.overlay||!this.model||!Array.isArray(point)||point.length!==2||
       !Number.isFinite(point[0])||!Number.isFinite(point[1])||
       !Number.isFinite(Math.fround(point[0]))||!Number.isFinite(Math.fround(point[1]))){
      this.clearDemoMarker();return false;
    }
    if(this.walkMarker)return true;
    if(!this.demoMarker){
      if(this.demoUnavailable)return false;
      let map,material,badge;
      try{
        // Endpoint labels sit above the route; keep the play disc below it.
        // Transparent gap at the tip preserves the actual turn/endpoint.
        const canvas=makeCanvas(96,208), ctx=canvas.getContext('2d');
        for(const [half,tip,color] of [[18,16,'#342252'],[12,33,'#ffffff']]){
          ctx.beginPath();ctx.moveTo(48,tip);ctx.lineTo(48-half,135);
          ctx.lineTo(48+half,135);ctx.closePath();ctx.fillStyle=color;ctx.fill();
        }
        for(const [r,color] of [[46,'#342252'],[41,'#ffffff'],[34,'#7733bd']]){
          ctx.beginPath();ctx.arc(48,160,r,0,2*Math.PI);ctx.fillStyle=color;ctx.fill();
        }
        ctx.beginPath();ctx.moveTo(39,142);ctx.lineTo(66,160);ctx.lineTo(39,178);
        ctx.closePath();ctx.fillStyle='#ffffff';ctx.fill();
        map=canvasTexture(canvas,null);
        material=new THREE.SpriteMaterial({
          map,sizeAttenuation:false,transparent:true,
          depthTest:false,depthWrite:false,toneMapped:false,fog:false
        });
        badge=new THREE.Sprite(material);
        badge.name='guide-demo';badge.renderOrder=9;
        badge.center.set(.5,1);
        const ndc=new THREE.Vector3();
        badge.onBeforeRender=(_renderer,_scene,camera)=>{
          // Flip only vertically at the bottom edge, never reverse play.
          ndc.setFromMatrixPosition(badge.matrixWorld).project(camera);
          // CSS pixels in the cropped viewport. Switch before the 52px
          // sprite clips, then require 8px extra room before returning.
          const bottom=(1+ndc.y)*this.height/2;
          const above=bottom<54||(badge.center.y===0&&bottom<62&&this.height-bottom>=54);
          badge.center.y=above?0:1;
          map.repeat.y=above?-1:1;map.offset.y=above?1:0;
        };
        this.overlay.add(badge);this.demoMarker=badge;
      }catch(e){
        // Optional badge: retry only on a new route, never every frame.
        this.demoUnavailable=true;
        if(badge&&badge.parent)badge.parent.remove(badge);
        if(material)material.dispose();
        if(map)map.dispose();
        return false;
      }
    }
    this.demoMarker.position.set(point[0],.85,point[1]);
    this.sizeDemoMarker();
    this.queueDraw();
    return true;
  }
  // 巡航沿路线弧长前视。相机朝向和位置共用同一时钟，不另开定时器。
  followWalk(marker,along,point,speed=1){
    if(!this.model||!this.overlay||!marker||!point)return;
    if(this.walkMarker===marker&&this.requestFrame){
      if(this.walkTo===along)return;
      const now=Date.now();
      // 低帧率设备可能在一次绘制前收到多次采样，保留未绘制的时间。
      const pending=this.walkMotion;
      this.walkMotion={from:this.walkAt,to:along,start:pending?Math.min(now,pending.last):now,last:pending?.last??now-16,
        duration:clamp((along-this.walkTo)*1000/(15*speed),16,100/speed)};
    }else{
      this.placeWalk(marker,along,point,16);
    }
    this.walkTo=along;
    this.queueDraw();
  }
  pauseWalk(){
    this.walkMotion=null;
    this.walkTo=this.walkAt;
  }
  // 只改变相对路线的机位，不改路径采样时钟。暂停时也可即时查看四周。
  recenterWalk(){
    if(!this.walkCamera||!this.walkMarker)return;
    if(!this.requestFrame){this.adjustWalk({preset:'ground'});return;}
    const {tilt,range,yaw}=this.walkCamera;
    this.walkReset={start:Date.now(),tilt,range,yaw:Math.atan2(Math.sin(yaw),Math.cos(yaw))};
    this.queueDraw();
  }
  adjustWalk({preset,ratio=1,yaw=0,pitch=0}){
    if(!this.walkMarker)return;
    this.walkReset=null;
    const camera=this.walkCamera;
    if(preset){
      const [tilt,range]=({home:[.34,110],top:[.06,65],angle:[Math.PI/4,42],ground:[1.03,23.32]})[preset];
      Object.assign(camera,{tilt,range,yaw:0});
    }else{
      camera.range=clamp(camera.range/ratio,14,150);
      camera.tilt=clamp(camera.tilt+pitch,.04,1.14);
      camera.yaw+=yaw;
    }
    this.positionWalk(this.walkMarker.pointAt(this.walkAt),0,true);
    this.queueDraw();
  }
  placeWalk(marker,along,point,dt){
    this.walkAt=along;
    const back=marker.pointAt(Math.max(0,along-3));
    const ahead=marker.pointAt(Math.min(marker.length,along+10));
    if(!back||!ahead)return;
    const dx=ahead[0]-back[0],dz=ahead[1]-back[1];
    const first=this.walkMarker!==marker;
    if(first){
      this.cancelTween();
      this.centerProjection();
      this.walkHome={target:this.target.clone(),angle:this.angle,pitch:this.pitch,distance:this.distance,framing:this.framing};
      this.framing=null;
      this.walkMarker=marker;
      this.fastMode(true);
      this.walkArrow=new THREE.Group();
      for(const [scale,color,order] of [[1.24,0xffffff,8],[1,0x073fbd,9]]){
        const geo=new THREE.BufferGeometry();
        geo.setAttribute('position',new THREE.Float32BufferAttribute([
          0,0,-1.65, -1,0,1, 0,0,.52, 0,0,-1.65, 0,0,.52, 1,0,1
        ],3));
        const mat=new THREE.MeshBasicMaterial({color:new THREE.Color(color).convertSRGBToLinear(),
          side:THREE.DoubleSide,transparent:true,depthTest:false,depthWrite:false,fog:false,toneMapped:false});
        const mesh=new THREE.Mesh(geo,mat);
        mesh.scale.setScalar(scale);mesh.renderOrder=order;
        this.walkArrow.add(mesh);
      }
      this.walkArrow.renderOrder=6;
      this.overlay.add(this.walkArrow);
      this.walkBlocks=buildings.filter(b=>b.campus===this.campus.id&&b.h>3&&b.cat!=='校门').map(b=>{
        const rotated=Math.abs(b.rot)%180===90;
        return {x:b.x,z:b.z,h:b.h,w:(rotated?b.d:b.w)/2+1,d:(rotated?b.w:b.d)/2+1};
      });
    }
    if(first||!this.walkCamera)this.walkCamera={tilt:Math.atan2(20,12),range:Math.hypot(20,12),yaw:0,heading:this.angle};
    this.angle=this.walkCamera.heading;
    if(Math.hypot(dx,dz)>.05){
      const yaw=Math.atan2(-dx,-dz),delta=yaw-this.angle;
      const turn=Math.atan2(Math.sin(delta),Math.cos(delta));
      this.angle+=first?turn:clamp(turn*(1-Math.exp(-dt/190)),-.0026*dt,.0026*dt);
      // 箭头平滑预告弯道，保持在镜头前方，过正南时不反向转整圈。
      const leadAngle=yaw-this.angle;
      const heading=this.angle+clamp(Math.atan2(Math.sin(leadAngle),Math.cos(leadAngle)),-.42,.42);
      const deltaArrow=heading-this.walkArrow.rotation.y;
      this.walkArrow.rotation.y=first?heading:this.walkArrow.rotation.y+
        Math.atan2(Math.sin(deltaArrow),Math.cos(deltaArrow))*(1-Math.exp(-dt/75));
    }
    this.walkCamera.heading=this.angle;
    this.positionWalk(point,dt,first);
  }
  positionWalk(point,dt,first){
    const {tilt,range,yaw,heading}=this.walkCamera;
    this.angle=heading+yaw;
    const back=Math.sin(tilt)*range;
    const sx=Math.sin(this.angle),sz=Math.cos(this.angle);
    // 背后有楼时提高视角，避免转弯时镜头落入楼内。
    let lift=0;
    for(const b of this.walkBlocks){
      // 根据当前机位距离筛选附近建筑。
      const {w,d}=b;
      if(Math.abs(point[0]-b.x)>w+back+9||Math.abs(point[1]-b.z)>d+back+9)continue;
      for(let t=back;t>0;t-=2){
        const gap=Math.max(Math.abs(point[0]+sx*t-b.x)-w,Math.abs(point[1]+sz*t-b.z)-d);
        if(gap<9)lift=Math.max(lift,12+Math.max(0,b.h-6)*clamp(1-gap/9,0,1));
        if(gap<=0)break;
      }
    }
    const desiredHeight=Math.max(7,Math.cos(tilt)*range,lift);
    // 出弯后缓降，避免贴近楼角时反复起伏。
    this.walkHeight=first?desiredHeight:Math.max(desiredHeight,
      desiredHeight+(this.walkHeight-desiredHeight)*Math.exp(-dt/650));
    const lead=Math.min(7,back*.35,12*this.height/this.fullHeight);
    this.target.set(point[0]-lead*sx,0,point[1]-lead*sz);
    this.pitch=Math.atan2(back+lead,this.walkHeight);
    this.distance=Math.hypot(back+lead,this.walkHeight);
    this.walkArrow.position.set(point[0],.95,point[1]);
    this.walkArrow.scale.setScalar(Math.min(2,this.distance/30));
    this.camFresh=false;
  }
  endWalk(){
    this.walkReset=null;
    this.walkMotion=null;
    if(!this.walkMarker)return;
    const home=this.walkHome;
    this.target.copy(home.target);
    this.angle=home.angle;this.pitch=home.pitch;this.distance=home.distance;this.framing=home.framing;
    this.walkCamera=this.walkMarker=this.walkHome=this.walkBlocks=null;
    release(this.walkArrow);this.walkArrow=null;
    this.camFresh=false;
    this.centerProjection();
    if(this.framing)this.fit();
    this.fastMode(false);
  }
  sizeDemoMarker(){
    if(!this.demoMarker)return;
    const unit=Math.tan(this.camera.fov*Math.PI/360)/this.fullHeight;
    this.demoMarker.scale.set(48*unit,104*unit,1);
  }
  clearDemoMarker(){
    if(this.walkMarker){this.endWalk();if(this.model)this.queueDraw();}
    if(!this.demoMarker)return;
    release(this.demoMarker);this.demoMarker=null;
    if(this.model)this.queueDraw();
  }
  clearRoute(){this.endWalk();release(this.overlay);this.overlay=null;this.demoMarker=null;this.demoUnavailable=false;}
  showRoute(route,fit=true){
    this.clearRoute();this.overlay=this.model.showWalkingRoute(route,this.model.group);
    if(fit)this.frame(route.points);
  }
  frame(points){
    this.cancelTween();
    const xs=points.map(p=>p[0]),zs=points.map(p=>p[1]);
    const l=Math.min(...xs),r=Math.max(...xs),n=Math.min(...zs),s=Math.max(...zs);
    this.target.set((l+r)/2,0,(n+s)/2);this.angle=0;this.pitch=.025;
    this.framing={width:r-l+40,depth:s-n+40,padding:1.08};
    this.centerProjection();this.fit();this.draw();
  }
  step(route,leg){
    if(!this.overlay||!leg)return;
    const mesh=this.overlay.getObjectByName('guide-section'), offsets=mesh.userData.offsets;
    mesh.geometry.setDrawRange(offsets[leg.from],offsets[leg.to]-offsets[leg.from]);
    const p=route.points[leg.to];this.overlay.getObjectByName('guide-turn').position.set(p[0],.8,p[1]);this.draw();
  }
  // 内存告急时释放非当前校区的缓存场景。缓存换来的切换提速（380ms→8ms）
  // 在低端机上不如"别崩"重要；释放后切回会重建，但不会 OOM 闪退。
  releaseCached(){
    if(!this.campusCache||!this.campusCache.size)return 0;
    let n=0;
    for(const m of this.campusCache.values()){ if(m&&m.group)release(m.group); n++; }
    this.campusCache.clear();
    return n;
  }
  // 切回前台时检查 WebGL 上下文是否已被系统回收（低端机/长时间后台常见），
  // 丢了就返回 false，由页面重建视图，避免一片黑屏却无提示。
  contextAlive(){
    try{
      const gl=this.renderer&&this.renderer.getContext&&this.renderer.getContext();
      if(!gl)return false;
      if(gl.isContextLost&&gl.isContextLost())return false;
      return true;
    }catch(err){return false;}
  }
  dispose(){
    clearTimeout(this.buildTimer);clearTimeout(this.labelTimer);clearTimeout(this.nightTimer);
    clearTimeout(this.tweenTimer);this.tween=null;
    this.orbitGeneration=null;
    clearTimeout(this.orbitTimer);this.orbitTimer=null;this.orbitOn=false;this.orbitLast=null;
    if(this.frameId!=null&&this.cancelFrame)this.cancelFrame(this.frameId);
    this.clearRoute();release(this.scene);
    // 缓存的校区已摘离 scene，release(scene) 覆盖不到，逐个释放避免内存泄漏
    if(this.campusCache){for(const m of this.campusCache.values())release(m.group);this.campusCache.clear();}
    this.renderer.dispose();this.model=null;
  }
}
module.exports=CampusView;
