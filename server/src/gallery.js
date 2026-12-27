import {randomUUID} from "node:crypto";
import {all,db,one,run,tx} from "./db.js";
import {updateProduct} from "./business/inventory.js";
import {recorded} from "./business/undo.js";
import {scenesFor} from "./gallery-scenes.js";
import {linked} from "./gallery-account.js";

db.exec(`
 CREATE TABLE IF NOT EXISTS photo_reviews(
   token TEXT PRIMARY KEY, shop INTEGER NOT NULL, url TEXT NOT NULL, kind TEXT NOT NULL,
   product INTEGER, base TEXT, label TEXT, sent INTEGER DEFAULT 0, state TEXT DEFAULT 'waiting',
   created TEXT DEFAULT CURRENT_TIMESTAMP, UNIQUE(shop,url)
 );
 CREATE INDEX IF NOT EXISTS reviews_due ON photo_reviews(shop,sent,state);
 CREATE TABLE IF NOT EXISTS gallery_jobs(
   id TEXT PRIMARY KEY,shop INTEGER NOT NULL, product INTEGER NOT NULL, code TEXT NOT NULL,
   base TEXT NOT NULL, state TEXT DEFAULT 'waiting', created TEXT DEFAULT CURRENT_TIMESTAMP,
   tries INTEGER DEFAULT 0, UNIQUE(shop,product,base)
 );
`);

export function notifyPhoto(shop,url,kind,product=null,base=null,label=null){
  run("INSERT OR IGNORE INTO photo_reviews(token,shop,url,kind,product,base,label,sent) VALUES(?,?,?,?,?,?,?,?)",
    randomUUID(),shop,url,kind,product,base,label,kind==="owner"?1:0);
}

const current = (shop,id)=>one(`SELECT p.*, 'TL'||t.number code FROM products p JOIN tl_codes t ON t.product_id=p.id
 WHERE p.shop_id=? AND p.active=1 AND p.id=? AND NOT EXISTS(SELECT 1 FROM store_items WHERE product_id=p.id)`,shop,id);

export function requestGallery(shop,{code}){
  const id=one("SELECT product_id FROM tl_codes WHERE 'TL'||number=?",String(code))?.product_id;
  const p=id && current(shop,id);
  if(!p?.image_url?.startsWith("/api/product-photo/"))return {message:"أول شي ارفع صورة رئيسية للمنتج من عندك."};
  const old=one("SELECT * FROM gallery_jobs WHERE shop=? AND product=? AND base=?",shop,id,p.image_url);
  if(!linked(shop))return {message:"صور العرض بدها ربط حساب Cloudflare أول، من إعدادات المتجر."};
  if(old && old.state!=="waiting"){
    const n=run("UPDATE photo_reviews SET sent=0,token=lower(hex(randomblob(16))) WHERE shop=? AND product=? AND base=? AND kind='draft' AND state='waiting'",shop,id,p.image_url).changes;
    if(n && old.state==="done")return {message:"رح أبعثلك المعاينات اللي لسا ما اخترتها."};
    // اللي تخطّاها بنولّد بدالها، واللي أضافها بتضل
    run("UPDATE photo_reviews SET state='old' WHERE shop=? AND product=? AND base=? AND kind='draft' AND state='skipped'",shop,id,p.image_url);
    if(nextScene(old)<0)return {message:"كل صور العرض لهاد المنتج صارت بالمعرض."};
    run("UPDATE gallery_jobs SET state='waiting',tries=0 WHERE id=?",old.id);
    return {message:"بجهّز صور جديدة لـ "+code+". ببعثلك كل صورة للمراجعة لما تجهز."};
  }
  run("INSERT OR IGNORE INTO gallery_jobs(id,shop,product,code,base) VALUES(?,?,?,?,?)",randomUUID(),shop,id,code,p.image_url);
  return {message:"طلب صور العرض محفوظ لـ "+code+". ببعثلك كل صورة للمراجعة لما تجهز."};
}

// Resolve new primary uploads only after the product form has been saved.
// A preview from an abandoned form never starts a generation job.
export function collect(shop){
  run(`INSERT OR IGNORE INTO gallery_jobs(id,shop,product,code,base)
    SELECT lower(hex(randomblob(16))),r.shop,p.id,'TL'||t.number,r.url FROM photo_reviews r
    JOIN products p ON p.image_url=r.url AND p.shop_id=r.shop AND p.active=1
    JOIN tl_codes t ON t.product_id=p.id
    WHERE r.shop=? AND r.kind IN ('web','bill','owner') AND r.created>datetime('now','-7 days')
    AND NOT EXISTS (SELECT 1 FROM store_items WHERE product_id=p.id)
    AND NOT EXISTS (SELECT 1 FROM gallery_jobs j WHERE j.shop=r.shop AND j.base=r.url)
    GROUP BY r.url`,shop);
}
export function nextPreview(shop){
  collect(shop);
  const row=one(`SELECT r.*,i.bytes FROM photo_reviews r JOIN product_images i ON i.shop_id=r.shop AND i.key=substr(r.url,20)
    WHERE r.shop=? AND r.sent=0 AND r.state='waiting' ORDER BY r.rowid LIMIT 1`,shop);
  if(!row)return {item:null};
  const p=row.product?current(shop,row.product):one(`SELECT p.name,'TL'||t.number code FROM products p JOIN tl_codes t ON p.id=t.product_id
    WHERE p.shop_id=? AND p.active=1 AND (p.image_url=? OR instr(p.photos,?)) LIMIT 1`,shop,row.url,row.url);
  if(row.kind==="draft" && (!p || p.image_url!==row.base)){
    run("UPDATE photo_reviews SET state='stale' WHERE token=?",row.token);
    return {item:null};
  }
  const title=p?p.code+" · "+p.name+"\n":"";
  const text=title+(row.kind==="draft"?"صورة عرض مقترحة · "+row.label+"\nتأكد من التفاصيل قبل الإضافة."+
    (p.parent_id || one("SELECT 1 FROM products WHERE parent_id=? AND active=1",p.id)?" الصورة بتظهر مع كل موديلات المنتج.":""):
    row.kind==="bill"?"صورة البضاعة بعد التحسين":p?"معاينة الصورة المرفوعة من المتجر":"معاينة من المتجر · الحفظ من شاشة المنتج");
  return {item:{token:row.token, draft:row.kind==="draft",text,preview:Buffer.from(row.bytes).toString("base64")}};
}
export function received(shop,{token}){
  run("UPDATE photo_reviews SET sent=1 WHERE shop=? AND token=?",shop,token);
  return {ok:true};
}
export function decide(shop,{token,accept}){
  return tx(()=>{
    const row=one("SELECT * FROM photo_reviews WHERE token=? AND shop=? AND kind='draft'",token,shop);
    if(!row || row.state!=="waiting")return {message:"هاي المعاينة قديمة أو أخذت قرارك فيها."};
    const p=current(shop,row.product);
    if(!p || p.image_url!==row.base)return {message:"المنتج أو صورته تغيّروا. اطلب صور جديدة."};
    if(accept===true){
      const group=one("SELECT photos FROM products WHERE id=? AND shop_id=?",p.parent_id||p.id,shop);
      const photos=[...new Set([...JSON.parse(group?.photos||"[]"),...JSON.parse(p.photos||"[]"),row.url])];
      if(photos.length>10)return {message:"المعرض مليان، احذف صورة من المتجر وجرّب كمان مرة."};
      recorded(shop,{title:"إضافة صورة عرض من واتساب",side:"shop"},()=>updateProduct(shop,p.id,{photos}));
    }else if(accept!==false)throw Error("invalid decision");
    else run("DELETE FROM product_images WHERE shop_id=? AND key=?",shop,row.url.slice(19));
    run("UPDATE photo_reviews SET state=?,sent=1 WHERE token=?",accept?"added":"skipped",token);
    return {message:accept?"✅ انضافت للمعرض · "+p.code:"تخطّيت الصورة · "+p.code};
  });
}

export function sourceFor(job){
  const p=current(job.shop,job.product);
  if(!p || p.image_url!==job.base || p.code!==job.code)return;
  return one("SELECT bytes FROM product_images WHERE shop_id=? AND key=?",job.shop,job.base.slice(19))?.bytes;
}

export const scenesOf=job=>{
  const p=one("SELECT p.name,p.category,g.name AS family,g.category AS family_category FROM products p LEFT JOIN products g ON g.id=p.parent_id WHERE p.id=? AND p.shop_id=?",job.product,job.shop);
  return scenesFor({name:[p?.family,p?.name].filter(Boolean).join(" "),category:p?.category||p?.family_category});
};
/** أول مشهد لسا ما إله صورة، أو -1 إذا خلصوا */
export function nextScene(job){
  const have=new Set(all("SELECT label FROM photo_reviews WHERE shop=? AND product=? AND base=? AND kind='draft' AND state<>'old'",job.shop,job.product,job.base).map(r=>r.label));
  return scenesOf(job).scenes.findIndex(([label])=>!have.has(label));
}
export function saveDraft(job,index,bytes){
  return tx(()=>{
    if(!one("SELECT 1 FROM gallery_jobs WHERE id=? AND state='waiting'",job.id))return;
    if(!sourceFor(job)){
      run("UPDATE gallery_jobs SET state='stale' WHERE id=?",job.id);
      return;
    }
    const label=scenesOf(job).scenes[index]?.[0];
    if(!label||index!==nextScene(job))return;
    const key=randomUUID();
    run("INSERT INTO product_images VALUES(?,?,?)",key,job.shop,bytes);
    notifyPhoto(job.shop,"/api/product-photo/"+key,"draft",job.product,job.base,label);
    run("UPDATE gallery_jobs SET tries=0,state=? WHERE id=?",nextScene(job)<0?"done":"waiting",job.id);
    return true;
  });
}
