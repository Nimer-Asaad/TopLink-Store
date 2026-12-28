import sharp from "sharp";
import {readFileSync} from "node:fs";
import {cleanMargins} from "./margins.js";
const studio=readFileSync(new URL("./studio.png",import.meta.url));

// Reuse the photographed face, never synthesize plugs or their contacts.
export async function detail(bytes,index){
  const size=1024;
  const img=await sharp(bytes).resize(size,size,{fit:"contain",background:"#fff"}).removeAlpha().raw().toBuffer();
  const bg=await sharp(studio).resize(size,size).removeAlpha().raw().toBuffer();
  const diff=(i)=>Math.max(...[0,1,2].map(c=>Math.abs(img[i+c]-bg[i+c])));
  const branded=[100,350,620,800].filter(y=>diff(3*(size*y+24))<25).length>=3;
  const rows=new Uint16Array(size),cols=new Uint16Array(size);
  for(let y=100;y<941;y++)for(let x=50;x<974;x++){
    const i=3*(size*y+x);
    if(branded?diff(i)>30:Math.min(img[i],img[i+1],img[i+2])<232){rows[y]++;cols[x]++}
  }
  const lo=cols.findIndex(n=>n>48), hi=cols.findLastIndex(n=>n>48);
  const top=rows.findIndex(n=>n>Math.max(36,(hi-lo)*.35));
  const bottom=rows.findLastIndex(n=>n>Math.max(36,(hi-lo)*.35));
  if(hi-lo<80||bottom-top<80)throw Object.assign(Error("no reliable detail"),{status:422});
  const x=(lo+hi)/2,y=top+(bottom-top)*(index ? .39 : .37);
  const side=Math.round(Math.max(150, Math.min(680,Math.min(hi-lo,bottom-top)*(index?1.35:1.02))));
  const bounds=(centre)=>Math.min(size-side,Math.max(0,Math.round(centre-side/2)));
  const raw={width:size,height:size,channels:3};
  const w=index?728:510;
  const layers=[];
  const card=await sharp(img,{raw}).ensureAlpha().raw().toBuffer();
  if(branded)cleanMargins(card,size,{left:lo,top,width:hi-lo,height:bottom-top});
  const source=sharp(card,{raw:{...raw,channels:4}});
  const zoom=await source.clone().extract({left:bounds(x),top:bounds(y),width:side,height:side}).resize(w,w).png().toBuffer();
  const round=(diameter,color)=>Buffer.from('<svg width="'+diameter+'" height="'+diameter+'"><circle cx="50%" cy="50%" r="50%" fill="'+color+'"/></svg>');
  const left=index?148:468,up=index?150:245;
  if(!index){
    const full=await source.clone().extract({left:lo,top,width:hi-lo+1,height:bottom-top+1})
      .resize(380,750,{fit:"inside"}).png().toBuffer({resolveWithObject:true});
    layers.push({input:full.data,left:Math.round(240-full.info.width/2),top:Math.round(520-full.info.height/2)});
  }
  layers.push({input:round(w+14,"#071832"),left:left-7,top:up-7},
    {input:round(w+4,"#55dfff"),left:left-2,top:up-2},
    {input:await sharp(zoom).composite([{input:round(w,"white"),blend:"dest-in"}]).png().toBuffer(),left,top:up});
  return sharp(studio).resize(size,size).composite(layers).jpeg({quality:93}).toBuffer();
}
