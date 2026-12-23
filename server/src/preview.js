// رابط منتج واحد ‎/?p=رمز: واتساب بيقرأ الصفحة قبل ما يعرض الرابط، فمنحط فيها اسم المنتج وصورته وسعره.
import fs from "node:fs";
import { openShop, readCatalog } from "./store.js";

const escape = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** null = ما في هيك منتج بالمتجر، فبتنفتح الصفحة العادية */
export function productPreview(shopId, code, site) {
  const shop = openShop(shopId);
  const card = shop && readCatalog(shop.id).find((c) => c.items.some((i) => i.id === code));
  if (!card) return null;
  const item = card.items.find((i) => i.id === code);
  const choice = item.choice.filter(Boolean).join("، ");
  const image = item.image || card.image;
  const price = item.price === null ? "" : `${item.price / 100} ${shop.currency}`;
  return {
    title: card.name + (choice ? ` (${choice})` : ""),
    description: [item.available ? price : "غير متوفر", shop.name].filter(Boolean).join(" · "),
    image: image && new URL(image, site).href,
    url: `${site}/?p=${encodeURIComponent(code)}`,
  };
}

export function withPreview(html, { title, description, image, url }) {
  const tags = [["og:type", "product"], ["og:url", url], ["og:title", title], ["og:description", description], ...(image ? [["og:image", image]] : [])]
    .map(([name, value]) => `<meta property="${name}" content="${escape(value)}" />`);
  return html.replace(/<title>.*?<\/title>/, () => [`<title>${escape(title)}</title>`, ...tags].join("\n    "));
}

export const previewRoute = (page) => (req, res, next) => {
  const code = req.query.p;
  if (typeof code !== "string" || !code) return next();
  const proto = req.get("x-forwarded-proto") === "https" ? "https" : req.protocol;
  const site = `${proto}://${req.get("host")}`;
  const preview = URL.canParse(site) && productPreview(req.params.id, code, site);
  if (!preview) return next();
  const shop=openShop(req.params.id);
  const card=readCatalog(shop.id).find(c=>c.items.some(i=>i.id===code));
  const item=card.items.find(i=>i.id===code);
  const url=site+"/store/"+shop.id+"?p="+encodeURIComponent(code);
  const data={"@context":"https://schema.org","@type":"Product",name:preview.title,description:card.description,image:preview.image,sku:code,
    ...(item.price&&["₪","ILS"].includes(shop.currency)?{offers:{"@type":"Offer",url,priceCurrency:"ILS",price:item.price/100,availability:"https://schema.org/"+(item.available?"InStock":"OutOfStock")}}:{})};
  const tags='<link rel="canonical" href="'+escape(url)+'"><meta name="description" content="'+escape((card.description||preview.description).slice(0,165))+'"><script type="application/ld+json">'+JSON.stringify(data).replaceAll("<","\\u003c")+'</script>';
  res.set("Cache-Control", "no-cache").type("html").send(withPreview(fs.readFileSync(page, "utf8"), {...preview,url}).replace("</head>",()=>tags+"</head>"));
};
