const THREE=require('./three');
function makeCanvas(width,height){
  return wx.createOffscreenCanvas({type:'2d',width,height});
}
// 用像素上传程序绘制的纹理，避免 WebGL 依赖浏览器的 HTMLCanvasElement。
// target 限制纹理最大边；夜景发光图用 64 即可，白天立面仍按原尺寸生成
function canvasTexture(canvas,repeat,target){
  const w=canvas.width,h=canvas.height;
  const scale=Math.min(1,(target||384)/Math.max(w,h));
  const width=repeat?THREE.MathUtils.floorPowerOfTwo(w*scale):Math.max(1,Math.round(w*scale));
  const height=repeat?THREE.MathUtils.floorPowerOfTwo(h*scale):Math.max(1,Math.round(h*scale));
  const src=canvas.getContext('2d').getImageData(0,0,w,h).data;
  const pixels=new Uint8Array(width*height*4);
  // 建园时本函数占近半 CPU：改为 32 位视图一次搬一个 RGBA 像素（原来 4 次赋值），
  // 并预计算横向采样表，内层循环不再反复做浮点乘除。字节布局不变，画面无损。
  let s32, d32;
  try {
    s32=new Uint32Array(src.buffer,src.byteOffset,src.length>>2);
    d32=new Uint32Array(pixels.buffer,pixels.byteOffset,pixels.length>>2);
  } catch(e) { s32=d32=null; }
  if(s32&&d32){
    if(w===width&&h===height){
      for(let y=0;y<h;y++)d32.set(s32.subarray((h-1-y)*w,(h-y)*w),y*w);
    }else{
      const xmap=new Int32Array(width);
      for(let x=0;x<width;x++)xmap[x]=Math.min(w-1,Math.floor((x+.5)*w/width));
      for(let y=0;y<height;y++){
        const row=Math.min(h-1,Math.floor((height-y-.5)*h/height))*w;
        let j=y*width;
        for(let x=0;x<width;x++)d32[j++]=s32[row+xmap[x]];
      }
    }
  }else if(w===width&&h===height){
    const stride=w*4;
    for(let y=0;y<h;y++)pixels.set(src.subarray((h-1-y)*stride,(h-y)*stride),y*stride);
  }else for(let y=0;y<height;y++){
    const row=Math.min(h-1,Math.floor((height-y-.5)*h/height))*w;
    for(let x=0;x<width;x++){
      const i=(row+Math.floor((x+.5)*w/width))*4, j=(y*width+x)*4;
      pixels[j]=src[i];pixels[j+1]=src[i+1];pixels[j+2]=src[i+2];pixels[j+3]=src[i+3];
    }
  }
  const t=new THREE.DataTexture(pixels,width,height,THREE.RGBAFormat);
  t.encoding=THREE.sRGBEncoding;t.magFilter=t.minFilter=THREE.LinearFilter;
  if(repeat){
    t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(...repeat);
    t.generateMipmaps=true;t.minFilter=THREE.LinearMipmapLinearFilter;
  }
  t.needsUpdate=true;return t;
}
module.exports={makeCanvas,canvasTexture};
