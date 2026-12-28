// بيولّد صور العرض وحدة وحدة، وكل وحدة بتستنى قرار صاحب المحل على الواتساب.
import {detail} from "./detail.js";
import sharp from "sharp";
import {readFileSync} from "node:fs";
import {all,one,run} from "./db.js";
import {account,linked,problem,runUrl,useOne} from "./gallery-account.js";
import {notice,collect,nextScene,saveDraft,scenesOf,sourceFor} from "./gallery.js";
import {promptFor} from "./gallery-scenes.js";

const TRIES=3;
/** prompt = نص promptFor. Cloudflare بيطلب صورة مرجعية أصغر من 512 */
export async function generate({account,token},bytes,prompt,post=fetch){
  const ref=await sharp(bytes).resize(480,480,{fit:"contain",background:"#fff"}).jpeg({quality:92}).toBuffer();
  const form=new FormData();
  form.set("input_image_0",new Blob([ref],{type:"image/jpeg"}),"product.jpg");
  form.set("width","1024");
  form.set("height","1024");
  form.set("prompt",prompt);
  const res=await post(runUrl(account),
    {method:"POST",headers:{Authorization:"Bearer "+token},body:form,redirect:"error",signal:AbortSignal.timeout(95000)});
  if(!res.ok)throw Object.assign(Error("generation failed"),{status:res.status});
  const data=await res.json();
  const image=Buffer.from(data.result.image,"base64");
  const logo=await sharp(readFileSync(new URL("./studio.png",import.meta.url))).resize(1024,1024)
    .extract({left:0,top:0,width:247,height:89}).png().toBuffer();
  return sharp(image).resize(1024,1024).composite([{input:logo,left:0,top:0}]).jpeg({quality:86,mozjpeg:true}).toBuffer();
}

let busy=false,after=0;
export async function galleryTick(post=fetch,now=Date.now()){
  if(busy||now<after)return;
  const shop=all("SELECT id FROM shops").map(s=>s.id).find(linked);
  if(!shop)return;
  collect(shop);
  const pending=all("SELECT * FROM gallery_jobs WHERE state='waiting' AND shop=? ORDER BY tries,rowid",shop);
  const job=pending.find(j=>scenesOf(j).exact)||pending[0];
  if(!job)return;
  const bytes=sourceFor(job);
  if(!bytes)return run("UPDATE gallery_jobs SET state='stale' WHERE id=?",job.id);
  const index=nextScene(job);
  if(index<0)return run("UPDATE gallery_jobs SET state='done' WHERE id=?",job.id);
  const kind=scenesOf(job);
  if(!kind.exact && !useOne()){
    for(const pending of all("SELECT * FROM gallery_jobs WHERE state='waiting' AND shop=?",shop).filter(j=>!scenesOf(j).exact))
      notice(pending,"limit","خلصت حصّة اليوم. بكمل تلقائياً بعد تجددها.");
    return;
  }
  notice(job,"start","🎨 بلّشت توليد صور العرض. العدد "+job.target+". ببعثلك كل صورة أول ما تجهز.");
  busy=true;
  try{
    const image=kind.exact ? await detail(bytes,index) : await generate(account(shop),bytes,promptFor(kind,kind.scenes[index][1]),post);
    saveDraft(job,index,image);
    if(!kind.exact)problem(shop);
  }catch(e){
    const status=Number(e.status)||0;
    console.warn("gallery generation failed",status||e.message);
    if([401,403].includes(status))problem(shop,"Cloudflare رفض المفتاح، اربطه من جديد.");
    else if(status===429)problem(shop,"خلصت حصّة اليوم المجانية عند Cloudflare، والباقي بيكمّل لحاله.");
    else{
      // صورة وحدة ما بتزبط ما بتوقّف الباقي
      const tries=status===400||status===422?TRIES:job.tries+1;
      run("UPDATE gallery_jobs SET tries=?,state=? WHERE id=?",tries,tries>=TRIES?"failed":"waiting",job.id);
    }
    const failed=one("SELECT state FROM gallery_jobs WHERE id=?",job.id)?.state==="failed";
    notice(job,failed?"failed":"delay",failed?"تعذّر إكمال الصور. جرّب من جديد بكتابة صور عرض "+job.code:
      [401,403].includes(status)?"التوليد متوقف. راجع ربط Cloudflare بإعدادات المتجر.":
      status===429?"وصلنا حد الخدمة. رح أرجع أحاول تلقائياً.":"التوليد تأخّر، رح أرجع أحاول تلقائياً.");
    after=now+([401,403,429].includes(status)?3600000:120000);
  }finally{busy=false}
}
/** بعد ربط مفتاح جديد ما في داعي نستنى */
export const wakeGallery=()=>{after=0};
