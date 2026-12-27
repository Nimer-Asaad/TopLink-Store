import sharp from "sharp";
import ort from "onnxruntime-node";
import path from "node:path";

// Find the four long edges of printed packaging. Preserve the entire face,
// including low-contrast text which foreground segmentation can erase.
export function box(rgb, w, h) {
  function line(vertical, end, start=3) {
    const n = vertical ? w : h, m = vertical ? h : w;
    let best = 0, found;
    for (let slope = -0.08; slope <= .081; slope += .005) {
      for (let d = start; d < n * .37; d += 2) {
        const centre = end ? n-d : d;
        let score = 0;
        for (let i=0;i<80;i++) {
          const along = Math.floor(m*(.30+i*.005)), cross = Math.round(centre+slope*(along-m/2));
          if (cross < 3 || cross >= n-3) continue;
          const mid = 3*(vertical ? along*w+cross : cross*w+along), delta = 9*(vertical ? 1 : w);
          let diff = 0;
          for (let c=0;c<3;c++) diff += Math.abs(rgb[mid+c-delta]-rgb[mid+c+delta]);
          score += Math.min(1,diff/215);
        }
        score *= 1-.85*d/n;
        if (score>best) {best=score; found=(v)=>centre+slope*(v-m/2);}
      }
    }
    return best>34 ? found : null;
  }
  let l=line(true,false),r=line(true,true),t=line(false,false),b=line(false,true);
  if (!(l&&r&&t&&b)) return null;
  // A second package above the subject can provide a stronger edge.
  for(let y=Math.floor(t(w/2)+h*.03);y<h*.33;y+=5){
    let red=0;
    for(let x=Math.floor(w*.12);x<w*.88;x++){
      const i=3*(y*w+x);
      if(rgb[i]>rgb[i+1]*2 && rgb[i]>rgb[i+2]*1.8) red++;
    }
    if(red>w*.48){const lower=line(false,false,y+4); if(lower) t=lower;break;}
  }
  const width=Math.round(r(h/2)-l(h/2)),height=Math.round(b(w/2)-t(w/2));
  if(width<w*.48 || height<h*.42) return null;
  const side=Math.ceil(Math.max(width,height)/.88),data=Buffer.alloc(side*side*4);
  for(let y=0;y<height;y++) for(let x=0;x<width;x++) {
    const u=x/width,v=y/height, sy=(t(x+l(h/2))+5)*(1-v)+(b(x+l(h/2))-3)*v;
    const sx=l(sy)*(1-u)+r(sy)*u;
    const i=3*(Math.min(h-1,Math.max(0,Math.round(sy)))*w+Math.min(w-1,Math.max(0,Math.round(sx))));
    const j=4*((y+((side-height)>>1))*side+x+((side-width)>>1));
    data[j]=rgb[i];data[j+1]=rgb[i+1];data[j+2]=rgb[i+2];data[j+3]=255;
  }
  const skin=(i)=>rgb[i]>85 && rgb[i]>rgb[i+1]*1.18 && rgb[i]<rgb[i+1]*2.15 && rgb[i+1]>rgb[i+2]*1.07 && rgb[i+1]<rgb[i+2]*1.75;
  const mask=Buffer.alloc(side*side);
  let count=0;
  for(let x=0;x<width;x++){
    const sx=Math.round(l(h/2)+x),sy=Math.round(t(sx));
    if (!skin(3*((sy-12)*w+sx)) || !skin(3*((sy-30)*w+sx))) continue;
    for(let y=0;y<height*.2;y++){
      const i=3*((sy+y)*w+sx);
      if(!skin(i)) continue;
      mask[(y+((side-height)>>1))*side+x+((side-width)>>1)]=255;
      count++;
    }
  }
  return {data,side,mask:count>width*height*.002 && count<width*height*.055 ? mask:null};
}

// ONNX Model Zoo super-resolution-10, sub-pixel CNN. Blend learned luminance
// detail with original pixels so that small print retains its native resolution.
let net;
export async function restore({data,side}) {
  net ??= ort.InferenceSession.create(path.join(path.dirname(process.argv[2]),"super-resolution-10.onnx"),{intraOpNumThreads:2,logSeverityLevel:3});
  const session=await net;
  const photo=sharp(data,{raw:{width:side,height:side,channels:4}}).resize(880).normalise({lower:1,upper:99.8});
  const rgba=await photo.raw().toBuffer();
  const gray=await sharp(rgba,{raw:{width:880,height:880,channels:4}}).removeAlpha().greyscale().resize(448).raw().toBuffer();
  const input=new Float32Array(448*448);
  for(let y=0;y<448;y++) for(let x=0;x<448;x++)
    input[(y>=224?2:0)*50176+(x>=224?50176:0)+(y%224)*224+x%224]=gray[y*448+x]/255;
  const output=(await session.run({input:new ort.Tensor("float32",input,[4,1,224,224])})).output.data;
  const lum=Buffer.alloc(1344*1344);
  for(let y=0;y<1344;y++) for(let x=0;x<1344;x++)
    lum[y*1344+x]=Math.max(0,Math.min(255,255*output[((y>=672?2:0)+(x>=672?1:0))*672*672+(y%672)*672+x%672]));
  const hi=await sharp(lum,{raw:{width:1344,height:1344,channels:1}}).resize(880).greyscale().raw().toBuffer();
  const lo=await sharp(gray,{raw:{width:448,height:448,channels:1}}).resize(880).greyscale().raw().toBuffer();
  for(let i=0;i<hi.length;i++) {
    const delta=Math.max(-14,Math.min(14,(hi[i]-lo[i])*.75));
    for(let c=0;c<3;c++) rgba[i*4+c]=Math.max(0,Math.min(255,rgba[i*4+c]+delta));
  }
  return rgba;
}

// Carve/LaMa-ONNX, Apache-2.0. Only replace small occlusions at the top edge.
let lama;
export async function repair(data,side,mask){
  lama ??= ort.InferenceSession.create(path.join(path.dirname(process.argv[2]),"lama_fp32.onnx"),{intraOpNumThreads:2,logSeverityLevel:3});
  const session=await lama, n=512*512;
  const src=await sharp(data,{raw:{width:side,height:side,channels:4}}).removeAlpha().resize(512).raw().toBuffer();
  const area=await sharp(mask,{raw:{width:side,height:side,channels:1}}).resize(512).greyscale().blur(3).raw().toBuffer();
  const image=new Float32Array(n*3), hole=new Float32Array(n);
  for(let i=0;i<n;i++){
    hole[i]=area[i]>6?1:0;
    for(let c=0;c<3;c++) image[c*n+i]=src[i*3+c]/255;
  }
  const out=(await session.run({image:new ort.Tensor("float32",image,[1,3,512,512]),mask:new ort.Tensor("float32",hole,[1,1,512,512])})).output.data;
  for(let i=0;i<side*side;i++){
    const j=Math.floor(Math.floor(i/side)*512/side)*512+Math.floor(i%side*512/side);
    if(!hole[j] || !data[i*4+3])continue;
    for(let c=0;c<3;c++)data[i*4+c]=Math.min(255,Math.max(0,out[j+c*n]));
  }
}
