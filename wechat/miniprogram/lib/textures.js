const THREE=require('./three');
function makeCanvas(width,height){
  return wx.createOffscreenCanvas({type:'2d',width,height});
}
// 用像素上传程序绘制的纹理，避免 WebGL 依赖浏览器的 HTMLCanvasElement。
function canvasTexture(canvas,repeat){
  const w=canvas.width,h=canvas.height;
  const scale=Math.min(1,384/Math.max(w,h));
  const width=repeat?THREE.MathUtils.floorPowerOfTwo(w*scale):Math.max(1,Math.round(w*scale));
  const height=repeat?THREE.MathUtils.floorPowerOfTwo(h*scale):Math.max(1,Math.round(h*scale));
  const src=canvas.getContext('2d').getImageData(0,0,w,h).data;
  const pixels=new Uint8Array(width*height*4);
  if(w===width&&h===height){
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
