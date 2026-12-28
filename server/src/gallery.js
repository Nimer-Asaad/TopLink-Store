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

db.exec(`CREATE TABLE IF NOT EXISTS gallery_events(
 token TEXT PRIMARY KEY, job TEXT, kind TEXT, text TEXT, sent INTEGER DEFAULT 0, UNIQUE(job,kind)
)`);
if(!all("PRAGMA table_info(photo_reviews)").some(r=>r.name==="progress"))
  db.exec("ALTER TABLE photo_reviews ADD COLUMN progress TEXT");
for(const col of ["remaining","target"]){
  if(!all("PRAGMA table_info(gallery_jobs)").some(r=>r.name===col))
    db.exec("ALTER TABLE gallery_jobs ADD COLUMN "+col+" INTEGER DEFAULT 3");
}

export function notice(job,kind,text){
  run("INSERT OR IGNORE INTO gallery_events(token,job,kind,text) VALUES(?,?,?,?)",randomUUID(),job.id,kind,job.code+" · "+text);
}

function available(job){
  const used=new Set(all("SELECT label FROM photo_reviews WHERE shop=? AND product=? AND base=? AND kind='draft' AND state IN ('added','waiting')",job.shop,job.product,job.base).map(r=>r.label));
  return scenesOf(job).scenes.filter(([label])=>!used.has(label));
}

export function requestGallery(shop,{code,offer,count}){
  if(offer)return tx(()=>{
    const job=one("SELECT * FROM gallery_jobs WHERE shop=? AND id=? AND state='ask'",shop,offer);
    if(!job||!sourceFor(job))return {message:"الطلب قديم أو الصورة تغيّرت. اطلب صور العرض من جديد."};
    if(![0,1,2,3].includes(count))return {message:"اختار العدد من الأزرار."};
    if(count && !linked(shop))return {message:"اربط Cloudflare من إعدادات المتجر أول."};
    const total=Math.min(count,available(job).length);
    if(total)run("UPDATE photo_reviews SET state='old' WHERE shop=? AND product=? AND base=? AND kind='draft' AND state='skipped'",shop,job.product,job.base);
    run("UPDATE gallery_jobs SET state=?,tries=0,target=?,remaining=? WHERE id=?",total?"waiting":"done",total,total,job.id);
    return {message:job.code+(total?" · ⏳ طلبك بالدور. عدد صور العرض المطلوبة "+total+"، وكل صورة بتوصلك للمراجعة.":" · تمام، ما رح أولّد صور إضافية.")};
  });
  const id=one("SELECT product_id FROM tl_codes WHERE 'TL'||number=?",String(code))?.product_id;
  const p=id && current(shop,id);
  if(!p?.image_url?.startsWith("/api/product-photo/"))return {message:"أول شي ارفع صورة رئيسية للمنتج من عندك."};
  if(!linked(shop))return {message:"صور العرض بدها ربط حساب Cloudflare أول، من إعدادات المتجر."};
  const old=one("SELECT * FROM gallery_jobs WHERE shop=? AND product=? AND base=?",shop,id,p.image_url);
  if(old?.state==="waiting")return {message:code+" · الطلب قيد التجهيز، باقي "+old.remaining+" من "+old.target+"."};
  if(old && !available(old).length){
    const n=run("UPDATE photo_reviews SET sent=0,token=lower(hex(randomblob(16))) WHERE shop=? AND product=? AND base=? AND kind='draft' AND state='waiting'",shop,id,p.image_url).changes;
    return {message:n?"رح أبعثلك المعاينات اللي لسا ما اخترتها.":"كل صور العرض لهاد المنتج صارت بالمعرض."};
  }
  run(`INSERT INTO gallery_jobs(id,shop,product,code,base,state) VALUES(?,?,?,?,?,'ask')
    ON CONFLICT(shop,product,base) DO UPDATE SET id=excluded.id,state='ask',tries=0`,randomUUID(),shop,id,code,p.image_url);
  return {message:code+" · رح أبعثلك خيارات عدد الصور."};
}

// Resolve new primary uploads only after the product form has been saved.
// A preview from an abandoned form never starts a generation job.
export function collect(shop){
  run(`INSERT OR IGNORE INTO gallery_jobs(id,shop,product,code,base,state)
    SELECT lower(hex(randomblob(16))),r.shop,p.id,'TL'||t.number,r.url,'ask' FROM photo_reviews r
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
    WHERE r.shop=? AND r.sent=0 AND r.state='waiting' ORDER BY r.kind='draft',r.rowid LIMIT 1`,shop);
  if(!row || row.kind==="draft"){
    const event=one(`SELECT e.* FROM gallery_events e JOIN gallery_jobs j ON j.id=e.job
      WHERE j.shop=? AND e.sent=0 AND j.state!='stale' ORDER BY e.rowid LIMIT 1`,shop);
    if(event)return {item:{token:event.token,text:event.text,type:"status"}};
    const job=one(`SELECT j.*,p.name FROM gallery_jobs j JOIN products p ON p.id=j.product
      WHERE j.shop=? AND j.state='ask' AND p.active=1 AND p.image_url=j.base
      AND NOT EXISTS(SELECT 1 FROM gallery_events e WHERE e.job=j.id AND e.kind='offer') ORDER BY j.rowid LIMIT 1`,shop);
    if(job && linked(shop)){
      const scenes=available(job);
      const source=sourceFor(job);
      if(scenes.length && source)return {item:{token:job.id,type:"offer",count:scenes.length,preview:Buffer.from(source).toString("base64"),
        text:job.code+" · "+job.name+"\nهاي الصورة الرئيسية المحفوظة. كم صورة عرض بدك منها؟\n"+scenes.map(([label])=>label).join("، ")+"\nإذا بدك تعتمد صورة جديدة، احفظها كرئيسية واستنى سؤالها."}};
      run("UPDATE gallery_jobs SET state='done' WHERE id=?",job.id);
    }
  }
  if(!row)return {item:null};
  const p=row.product?current(shop,row.product):one(`SELECT p.name,'TL'||t.number code FROM products p JOIN tl_codes t ON p.id=t.product_id
    WHERE p.shop_id=? AND p.active=1 AND (p.image_url=? OR instr(p.photos,?)) LIMIT 1`,shop,row.url,row.url);
  if(row.kind==="draft" && (!p || p.image_url!==row.base)){
    run("UPDATE photo_reviews SET state='stale' WHERE token=?",row.token);
    return {item:null};
  }
  if(row.kind==="draft"){
    const kind=scenesOf(row);
    if(kind.exact&&!kind.scenes.some(([label])=>label===row.label)){
      run("UPDATE photo_reviews SET state='stale' WHERE token=?",row.token);
      return {item:null};
    }
  }
  const title=p?p.code+" · "+p.name+"\n":"";
  const text=title+(row.kind==="draft"?"صورة عرض مقترحة · "+row.label+(row.progress||"")+"\nتأكد من التفاصيل قبل الإضافة."+
    (p.parent_id || one("SELECT 1 FROM products WHERE parent_id=? AND active=1",p.id)?" الصورة بتظهر مع كل موديلات المنتج.":""):
    row.kind==="bill"?"صورة البضاعة بعد التحسين":p?"معاينة الصورة المرفوعة من المتجر":"معاينة من المتجر · الحفظ من شاشة المنتج");
  return {item:{token:row.token, draft:row.kind==="draft",text,preview:Buffer.from(row.bytes).toString("base64")}};
}
export function received(shop,{token}){
  run("INSERT OR IGNORE INTO gallery_events(token,job,kind,sent) SELECT id,id,'offer',1 FROM gallery_jobs WHERE shop=? AND id=?",shop,token);
  run("UPDATE gallery_events SET sent=1 WHERE token=? AND job IN (SELECT id FROM gallery_jobs WHERE shop=?)",token,shop);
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
      const kind=scenesOf(row);
      if(kind.exact && !kind.scenes.some(([label])=>label===row.label))
        return {message:"هاي معاينة قديمة ممكن تختلف فيها الوصلات. اطلب صور عرض "+p.code+" من جديد."};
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
  const name=[p?.family,p?.name].filter(Boolean).join(" ");
  const kind=scenesFor({name,category:p?.category||p?.family_category});
  if(kind.what==="charging cable"||kind.what==="charger"||/(?:\baux\b|\bhdmi\b|usb|type[ -]?c|تايب\s*سي|محو[ّ]?ل|وصلة|واصلة|كابل|كيبل|ادابتر|أدابتر|adapter|connector|3\.5\s*mm)/iu.test(name)){
    return {exact:true,scenes:[["المنتج مع تكبير التفاصيل"],["لقطة مقرّبة من الأصل"]]};
  }
  return kind;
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
    const done=job.remaining<=1||nextScene(job)<0;
    run("UPDATE gallery_jobs SET tries=0,remaining=remaining-1,state=? WHERE id=?",done?"done":"waiting",job.id);
    run("UPDATE photo_reviews SET progress=? WHERE shop=? AND url=?", " · "+(job.target-job.remaining+1)+"/"+job.target+(done?" ✅ خلص التوليد":""),job.shop,"/api/product-photo/"+key);
    return true;
  });
}
