// Only retouch small isolated marks with a plain paper surround.
// Keep the alpha and original artwork outside the local mask.
export function cleanMargins(data,side,bounds){
  if(!bounds){
    let l=side,t=side,r=0,b=0;
    for(let i=0;i<side*side;i++)if(data[i*4+3]>210){
      const x=i%side,y=Math.floor(i/side);
      l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);
    }
    bounds={left:l,top:t,width:r-l+1,height:b-t+1};
  }
  let {left,top,width,height}=bounds;
  if(Math.min(width,height)<125)return 0;
  const addr=(x,y)=>4*((y+top)*side+x+left);
  const paper=i=>data[i+3]>240 && Math.min(data[i],data[i+1],data[i+2])>198 && Math.abs(data[i]-data[i+2])<37;
  const skin=i=>data[i+3]>200 && data[i]>105 && data[i]>data[i+1]*1.14 && data[i]<data[i+1]*2 && data[i+1]>data[i+2]*1.06 && data[i+1]<data[i+2]*1.8;
  const pen=i=>data[i+3]>240 && data[i+2]>data[i]+5 && data[i+2]>data[i+1]+3 && data[i]<195;
  let changed=0;
  for(const right of [true,false])for(const lower of [false,true]){
    const w=Math.floor(width*.30),h=Math.floor(height*.16);
    const at=(x,y)=>addr(right?width-1-x:x,lower?height-1-y:y);
    const marks=[];
    let blue=0,hand=0,white=0;
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const i=at(x,y);
      if(paper(i))white++;
      if(skin(i)){hand++;marks.push([x,y]);}
      else if(x>w*.06 && y>h*.12 && data[i+3]>240 && data[i]<166 && data[i+2]>=data[i]-8){
        if(pen(i))blue++;
        marks.push([x,y]);
      }
    }
    if(white<w*h*.68 || marks.length<12)continue;
    const finger=hand>w*h*.025;
    if(!finger && (blue<12||blue>w*h*.065||hand>5))continue;
    let x0=w,y0=h,x1=0,y1=0;
    for(const [x,y] of marks){
      x0=Math.min(x,x0);x1=Math.max(x,x1);y0=Math.min(y,y0);y1=Math.max(y,y1);
    }
    if(finger && x0>3 && y0>3)continue;
    if(!finger && (x1-x0<w*.15 || y1-y0<h*.11 || x1-x0<(y1-y0)*1.05 || y0<h*.12))continue;
    const pad=Math.max(4,Math.round(Math.min(width,height)*.015));
    x0=Math.max(0,x0-pad);y0=Math.max(0,y0-pad);x1+=pad;y1+=pad;
    if(x1>=w||y1>=h)continue;
    let safe=true,ink=0;
    for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
      const i=at(x,y);
      if(!paper(i) && !skin(i)){
        if(data[i+3]<240 || Math.max(data[i],data[i+1],data[i+2])-Math.min(data[i],data[i+1],data[i+2])>55)safe=false;
        if(x===x1||y===y1||(!finger&&(x===x0||y===y0)))safe=false;
        if(data[i]<85 && !pen(i))ink++;
      }
    }
    if(!safe||ink>marks.length*.45 || (!finger && marks.length>(x1-x0)*(y1-y0)*.16))continue;
    for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
      const i=at(x,y);
      if(data[i+3]<240)continue;
      const a=at(x,y1),b=at(x1,y);
      if(!paper(a)||!paper(b))continue;
      // Sample neighbouring paper texture instead of stretching single scan lines.
      const dx=((x*37+y*19)%7),dy=((x*13+y*47)%7);
      const sample=at(x,Math.min(h-1,y1+dy));
      const other=at(Math.min(w-1,x1+dx),y);
      const weight=Math.min(1,(x1-x)/pad,(y1-y)/pad,x0?(x-x0)/pad:1,y0?(y-y0)/pad:1);
      for(let c=0;c<3;c++){
        const fill=(data[(paper(sample)?sample:a)+c]+data[(paper(other)?other:b)+c])/2;
        data[i+c]=Math.round(data[i+c]*(1-weight)+fill*weight);
      }
      changed++;
    }
  }
  return changed;
}