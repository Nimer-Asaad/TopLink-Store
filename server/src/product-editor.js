import { randomUUID,createHash } from "node:crypto";
import { one,run,tx } from "./db.js";
import { notifyPhoto } from "./gallery.js";
import { cleanPhoto } from "./photo-clean.js";
import { searchProducts,updateProduct } from "./business/inventory.js";
import { finishPhoto } from "./business/undo.js";
import { fail,once } from "./business/bot-bills.js";

const jpeg="data:image/jpeg;base64,";
function decode(photo) {
  const bytes=Buffer.from(typeof photo==="string" && photo.startsWith(jpeg)?photo.slice(jpeg.length):"","base64");
  if(bytes.length>6000000 || bytes[0]!==255 || bytes[1]!==216) throw fail(400,"ابعث صورة JPG واضحة");
  return bytes;
}
export async function webStudio(shop,photo){
  const original=decode(photo), ready=await cleanPhoto(photo,true);
  run("INSERT OR IGNORE INTO studio_photos(shop_id,source,original,state) VALUES (?,?,?,'web')",shop,"web:"+createHash("sha256").update(ready).digest("hex"),original);
  return ready;
}
export function products(shop,{q=""}){
  const rows=searchProducts(shop,String(q).slice(0,120),{limit:-1,localOnly:true});
  rows.sort((a,b)=>b.id-a.id);
  return {items:rows.slice(0,8).map(p=>({code:p.tl_code,name:p.name,price:p.sell_price,kind:p.parent_id?p.kind:null,
    group:!!one("SELECT 1 FROM products WHERE parent_id=? AND active=1",p.id),
    image:!!p.image_url,version:createHash("sha256").update(JSON.stringify([p.name,p.sell_price,p.image_url,p.kind])).digest("hex")}))};
}
export function change(shop,body){
  const {code,key,version,field,value}=body;
  return once(shop,key,"تعديل منتج من الواتساب",()=>{
    const p=products(shop,{q:code}).items.find(i=>i.code===code);
    if(!p || version!==p.version) throw fail(409,"المنتج تغيّر، اختاره من جديد");
    const id=one("SELECT product_id FROM tl_codes WHERE number=?",code.slice(2)).product_id;
    let patch;
    if(field==="name" && typeof value==="string" && value.trim() && value.length<=120) patch=p.kind?{kind:value.trim()}:{name:value.trim()};
    else if(field==="price" && typeof value==="number" && value>0 && value<=1000000) patch={sell_price:Math.round(value*100)/100};
    else if((field==="photo" || field==="extra") && typeof value==="string" && one("SELECT 1 FROM studio_photos WHERE shop_id=? AND product_id=? AND source=? AND state='ready'",shop,id,value)) {
      const {url}=one("SELECT url FROM studio_photos WHERE shop_id=? AND source=?",shop,value);
      if(field==="extra") {
        // المعرض لكل المنتج، مش للموديل لحاله
        const own=one("SELECT parent_id,photos FROM products WHERE id=?",id);
        const photos=JSON.parse((own.parent_id?one("SELECT photos FROM products WHERE id=?",own.parent_id):own)?.photos||"[]");
        if(photos.length>=10) throw fail(400,"المعرض مليان (10 صور)، احذف صورة من المتجر وجرّب كمان مرة");
        patch={photos:[...photos,url]};
      } else {
        patch={image_url:url};
        notifyPhoto(shop,url,"owner",id);
      }
    } else throw fail(400,"التعديل مش صحيح");
    try {updateProduct(shop,id,patch);} catch(e){throw fail(400,e.message);}
    return {ok:true};
  });
}
export function queuePhoto(shop,{key,index,code,photo}){
  let op=null,id,source;
  if(code && /^TL\d+$/.test(code)){
    id=searchProducts(shop,code).find(p=>p.supplied==null)?.id;
    source="edit:"+randomUUID();
  }else{
    const bill=one("SELECT * FROM bot_bills WHERE shop_id=? AND key=? AND undone=0",shop,key);
    if(!bill) throw fail(404,"الفاتورة مش موجودة");
    id=JSON.parse(bill.answer).photos?.find(p=>p.index===index)?.id;
    op=bill.op_id; source="bill:"+bill.id+":"+index;
  }
  if(!id) throw fail(400,"المنتج مش موجود");
  run("INSERT OR IGNORE INTO studio_photos(shop_id,source,original,product_id,op_id,state) VALUES (?,?,?,?,?,'queued')",shop,source,decode(photo),id,op);
  return {source};
}
let running=false;
export async function processPhotos(render=cleanPhoto){
  if(running)return;
  running=true;
  try{
    for(let row;(row=one("SELECT * FROM studio_photos WHERE state='queued' ORDER BY id LIMIT 1"));){
      try{
        const ready=await render(jpeg+Buffer.from(row.original).toString("base64"),true);
        tx(()=>{
          const {shop_id:shop,product_id:id,op_id:op}=row;
          const key=randomUUID(),url="/api/product-photo/"+key;
          const save=()=>run("INSERT INTO product_images VALUES (?,?,?)",key,shop,decode(ready));
          let state="ready";
          if(op){
            const empty=one("SELECT 1 FROM products WHERE id=? AND shop_id=? AND active=1 AND COALESCE(image_url,'')='' AND COALESCE(photos,'[]')='[]'",id,shop);
            state=empty && finishPhoto(shop,op,()=>{save();updateProduct(shop,id,{image_url:url});})?"done":"skipped";
          }else save();
          if(state==="done")notifyPhoto(shop,url,"bill",id);
          run("UPDATE studio_photos SET state=?,url=? WHERE id=?",state,state==="skipped"?null:url,row.id);
        });
      }catch(e){console.error("studio",row.id,e.message);run("UPDATE studio_photos SET state='failed' WHERE id=?",row.id);}
    }
  }finally{running=false;}
}
