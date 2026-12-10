const THREE=require('./three');
const {canvasTexture}=require('./textures');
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
    this.target=new THREE.Vector3();this.ray=new THREE.Raycaster();
    // 机位是否已在本帧更新过：transform 已经算过就不必在 draw 里再算一遍，
    // 拖拽时每帧能省掉一次 lookAt + 矩阵求逆，低端机掉帧主要来自这里。
    this.camFresh=false;
    // 环游状态显式初始化：不给默认值的话 stopOrbit 的 `if(!this.orbitOn)` 靠 undefined 兜底，
    // 外部（页面 / 回归用例）读 orbitOn 会拿到 undefined 而不是 false。
    this.orbitOn=false;this.orbitSpeed=1;this.orbitDir=1;this.orbitTimer=null;this.orbitLast=0;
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
  fitTo(w,h){
    if(!(w>0&&h>0))return;
    w=Math.round(w);h=Math.round(h);
    if(this.width===w&&this.height===h&&this.baseFull===h)return;
    this.width=w;this.height=h;this.baseFull=h;this.fullHeight=h;this.cropTop=0;
    this.updateProjection();
    this.renderer.setSize(w,h,false);
    if(this.model){this.limitCamera();this.positionCamera();this.renderer.render(this.scene,this.camera);}
  }
  updateProjection(){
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
    this.orbitOn=next;
    clearTimeout(this.orbitTimer);this.orbitTimer=null;
    this.orbitLast=0;
    if(!next)return;
    const tick=()=>{
      this.orbitTimer=null;
      if(!this.orbitOn)return;
      if(!this.loading&&this.model){
        this.cancelTween();
        // 增量按真实 delta 折算（与 1.1.4 惯性同一套思路）：定时器被系统节流、
        // 或主线程忙于建园/贴图时，一圈耗时仍按墙钟走，不会「设备越慢转得越慢」。
        // 上限 120ms：退后台再回来不会一下子跳过去一大段。
        const now=Date.now();
        const dt=this.orbitLast?Math.min(120,now-this.orbitLast):33;
        this.orbitLast=now;
        this.angle+=.0042*(dt/33)*(this.orbitSpeed||1)*(this.orbitDir||1);
        this.camFresh=false;
        this.draw();
      }
      this.orbitTimer=setTimeout(tick,33);
    };
    this.orbitTimer=setTimeout(tick,33);
  }
  stopOrbit(){
    if(!this.orbitOn)return;
    this.orbitOn=false;
    clearTimeout(this.orbitTimer);this.orbitTimer=null;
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
    const near=clamp(Math.min((this.camera.position.y-(this.highestRoof||0))*.32,this.distance*.12),3,40);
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
    const remaining=this.model.updateLabels(this.loading?0:3,this.width,this.height,gesture&&!this.loading);
    const t0=Date.now();
    this.renderer.render(this.scene,this.camera);
    // 建园阶段不调分辨率：自适应触发的重建会额外渲染一整帧，反而拖慢加载
    if(!this.loading)this.adapt(Date.now()-t0);
    if(animating&&!this.nightTimer){
      this.nightTimer=setTimeout(()=>{this.nightTimer=null;this.queueDraw();},40);
    }
    if(remaining&&!this.loading&&this.labelTimer==null){
      this.labelTimer=setTimeout(()=>{
        this.labelTimer=null;
        if(this.model)this.queueDraw();
      },Math.max(48,(this.gestureUntil||0)-Date.now()));
    }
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
      return false;
    }
    const now=Date.now(),dt=this.nightLast?Math.min(64,now-this.nightLast):16;
    this.nightLast=now;
    this.nightT+=(target-this.nightT)*Math.min(1,dt/240);
    this.applyNight();
    return true;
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
    // 首次入夜才把亮窗画布转成纹理，白天建园不必付这份开销
    if(t>.001)for(const m of state.windowMats){
      if(m.userData.glowCanvas&&!m.userData.glowReady){
        m.emissiveMap=canvasTexture(m.userData.glowCanvas,[1,1],64);
        m.userData.glowReady=true;m.needsUpdate=true;
      }
    }
    for(const m of state.windowMats)m.emissiveIntensity=t*2.4;
    for(const m of state.lampMats)m.color.copy(this.dayLamp).lerp(this.nightLamp,t);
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
      if(this.model)this.draw();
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
  clearRoute(){release(this.overlay);this.overlay=null;}
  showRoute(route){
    this.clearRoute();this.overlay=this.model.showWalkingRoute(route,this.model.group);
    this.frame(route.points);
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
    clearTimeout(this.orbitTimer);this.orbitTimer=null;this.orbitOn=false;this.orbitLast=0;
    if(this.frameId!=null&&this.cancelFrame)this.cancelFrame(this.frameId);
    this.clearRoute();release(this.scene);
    // 缓存的校区已摘离 scene，release(scene) 覆盖不到，逐个释放避免内存泄漏
    if(this.campusCache){for(const m of this.campusCache.values())release(m.group);this.campusCache.clear();}
    this.renderer.dispose();this.model=null;
  }
}
module.exports=CampusView;
