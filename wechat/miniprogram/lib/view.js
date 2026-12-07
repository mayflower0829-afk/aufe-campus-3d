const THREE=require('./three');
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
    this.scene.add(new THREE.HemisphereLight(0xfff9ef,0x84947a,.92));
    const sun=new THREE.DirectionalLight(0xffefce,1.05);sun.position.set(-230,440,180);this.scene.add(sun);
    this.target=new THREE.Vector3();this.ray=new THREE.Raycaster();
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
    if(this.model)release(this.model.group);
    this.pendingFocus=null;
    this.campus=campuses.find(c=>c.id===id);
    const places=buildings.filter(b=>b.campus===id);
    const roofs=places.flatMap(b=>[b.h,...(b.detail?.parts||[]).map(p=>(p.base||0)+p.h)]);
    this.highestRoof=Math.max(...roofs);
    this.safeEyeHeight=this.highestRoof+13;
    this.model=buildScene(this.campus,this.renderer,this.scene,this.camera);
    this.loading=true;
    const model=this.model;
    let lastPreview=0,step=0;
    const total=places.length+6;
    const batch=()=>{
      if(this.model!==model)return;
      try{
        const until=Date.now()+7;
        let done=false;
        do {
          done=model.build.next().done;
          step++;
        } while(!done&&Date.now()<until);
        // 建园进度回报给页面，避免长时间只显示"正在绘制"
        if(this.onProgress&&(step%5===0||done))this.onProgress(Math.min(.99,step/total));
        if(done){
          this.loading=false;
          if(this.pendingFocus){const b=this.pendingFocus;this.pendingFocus=null;this.focus(b);}
          else this.draw();
          onReady?.();
          return;
        }
        if(!lastPreview||Date.now()-lastPreview>110){lastPreview=Date.now();this.draw();}
        this.buildTimer=setTimeout(batch,10);
      }catch(err){this.loading=false;onError?.(err);}
    };
    this.placeHome();
    this.buildTimer=setTimeout(batch,20);
  }
  home(){this.placeHome();this.draw();}
  placeHome(){
    const [w,h]=this.campus.size;
    this.target.set(0,0,0);this.angle=0;this.pitch=.40;
    this.framing={width:w,depth:h,padding:1.08};
    this.centerProjection();this.fit();
  }
  fit(){
    const {width,depth,padding}=this.framing;
    const halfFov=Math.tan(this.camera.fov*Math.PI/360);
    const nearEdge=depth/2*Math.sin(this.pitch);
    const horizontal=width/2/(halfFov*this.camera.aspect);
    const vertical=depth/2*Math.cos(this.pitch)/(halfFov*this.height/this.fullHeight);
    this.distance=(Math.max(horizontal,vertical)+nearEdge)*padding;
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
  }
  draw(){
    this.limitCamera();this.positionCamera();
    const remaining=this.model.updateLabels(!this.loading&&Date.now()>=(this.gestureUntil||0)?3:0,this.width,this.height);
    const t0=Date.now();
    this.renderer.render(this.scene,this.camera);
    this.adapt(Date.now()-t0);
    if(remaining&&!this.loading&&this.labelTimer==null){
      this.labelTimer=setTimeout(()=>{
        this.labelTimer=null;
        if(this.model)this.queueDraw();
      },Math.max(48,(this.gestureUntil||0)-Date.now()));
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
      if(this.model)this.draw();
    });
  }
  // dPitch: 双指上下拖动调整俯仰，实现真正的多方位 3D 视角
  transform(from,to,ratio=1,twist=0,dPitch=0){
    if(!this.model||!Number.isFinite(ratio)||ratio<=0||!Number.isFinite(twist))return;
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
    return hit&&hit.object.userData.bid;
  }
  focus(b){
    const model=this.model.state.buildingObjs[b.id];
    if(!model){if(this.loading)this.pendingFocus=b;return;}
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
  clearRoute(){release(this.overlay);this.overlay=null;}
  showRoute(route){
    this.clearRoute();this.overlay=this.model.showWalkingRoute(route,this.model.group);
    this.frame(route.points);
  }
  frame(points){
    const xs=points.map(p=>p[0]),zs=points.map(p=>p[1]);
    const l=Math.min(...xs),r=Math.max(...xs),n=Math.min(...zs),s=Math.max(...zs);
    this.target.set((l+r)/2,0,(n+s)/2);this.angle=0;this.pitch=.025;
    this.framing={width:r-l+40,depth:s-n+40,padding:1.08};
    this.centerProjection();this.fit();this.draw();
  }
  step(route,leg){
    if(!this.overlay)return;
    const mesh=this.overlay.getObjectByName('guide-section'), offsets=mesh.userData.offsets;
    mesh.geometry.setDrawRange(offsets[leg.from],offsets[leg.to]-offsets[leg.from]);
    const p=route.points[leg.to];this.overlay.getObjectByName('guide-turn').position.set(p[0],.8,p[1]);this.draw();
  }
  dispose(){
    clearTimeout(this.buildTimer);clearTimeout(this.labelTimer);
    if(this.frameId!=null&&this.cancelFrame)this.cancelFrame(this.frameId);
    this.clearRoute();release(this.scene);
    this.renderer.dispose();this.model=null;
  }
}
module.exports=CampusView;
