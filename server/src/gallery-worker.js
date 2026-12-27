import sharp from "sharp";
import {readFileSync,existsSync} from "node:fs";
import {db,one,run} from "./db.js";
import {collect,sourceFor,draftCount,saveDraft} from "./gallery.js";

const scenes=[
  "Unboxed item alone, three-quarter hero view on a reflective navy studio surface.",
  "Close-up of the item properly fitted to a compatible device, showing the connection.",
  "Natural lifestyle photo of a person using the item correctly in a modern setting."
];
export async function generate({account,token},bytes,index,post=fetch){
  const ref=await sharp(bytes).resize(480,480,{fit:"contain"}).jpeg().toBuffer();
  const form=new FormData();
  form.set("input_image_0",new Blob([ref],{type:"image/jpeg"}),"product.jpg");
  form.set("width","1024");
  form.set("height","1024");
  form.set("prompt","Photograph the actual product depicted on this box, outside its packaging. Preserve its exact design, shape, color, connectors, dimensions and features. No packaging, added features, text, watermark or collage. Dark navy with soft electric blue highlights. Keep upper left empty. "+scenes[index]);
  const res=await post("https://api.cloudflare.com/client/v4/accounts/"+account+"/ai/run/@cf/black-forest-labs/flux-2-klein-4b",
    {method:"POST",headers:{Authorization:"Bearer "+token},body:form,redirect:"error",signal:AbortSignal.timeout(95000)});
  if(!res.ok)throw Object.assign(Error("generation failed"),{status:res.status});
  const data=await res.json();
  const image=Buffer.from(data.result.image,"base64");
  const logo=await sharp(readFileSync(new URL("./studio.png",import.meta.url))).resize(1024,1024)
    .extract({left:0,top:0,width:247,height:89}).png().toBuffer();
  return sharp(image).resize(1024,1024).composite([{input:logo,left:0,top:0}]).jpeg({quality:86,mozjpeg:true}).toBuffer();
}

db.exec("CREATE TABLE IF NOT EXISTS gallery_usage(day TEXT PRIMARY KEY, attempts INTEGER DEFAULT 0)");
let busy=false,after=0;
export async function galleryTick(){
  const shop=Number(process.env.POS_SHOP_ID);
  const path="/data/workers-ai-"+shop+".json";
  if(!shop||busy||Date.now()<after||!existsSync(path))return;
  const cfg=JSON.parse(readFileSync(path,"utf8"));
  if(cfg.free!==true||!/^[a-f0-9]{32}$/.test(cfg.account)||!cfg.token)return;
  collect(shop);
  const job=one("SELECT * FROM gallery_jobs WHERE state='waiting' AND shop=? ORDER BY rowid LIMIT 1",shop);
  if(!job)return;
  const bytes=sourceFor(job);
  if(!bytes)return run("UPDATE gallery_jobs SET state='stale' WHERE id=?",job.id);
  if(!run("INSERT INTO gallery_usage VALUES(date('now'),1) ON CONFLICT(day) DO UPDATE SET attempts=attempts+1 WHERE attempts<81").changes)return;
  busy=true;
  try{
    const index=draftCount(job);
    saveDraft(job,index,await generate(cfg,bytes,index));
  }catch(e){
    const status=Number(e.status)||0;
    console.warn("gallery generation failed",status);
    if(status===400||status===422)run("UPDATE gallery_jobs SET state='failed' WHERE id=?",job.id);
    after=Date.now()+([401,403,429].includes(status)?3600000:120000);
  }finally{busy=false}
}
