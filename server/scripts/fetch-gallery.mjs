import { writeFile, mkdir } from "node:fs/promises";
import { setTimeout as wait } from "node:timers/promises";
const dir = process.argv[2];
await mkdir(dir, { recursive: true });
let total = Infinity,
  rows = [];
for (let page = 1; rows.length < total; page++) {
  const query =
    "{products(filter:{},pageSize:40,currentPage:" +
    page +
    "){total_count items{uid name url_key media_gallery{url position disabled} description{html} short_description{html} rating_summary review_count reviews(pageSize:50){items{summary text average_rating}}}}}";
  for (let attempt = 1; ; attempt++) {
    try {
      const r = await fetch("https://atoz.ps/api/graphql", {
        method: "POST",
        headers: { "content-type": "application/json", store: "ar" },
        body: JSON.stringify({ query }),
        signal: AbortSignal.timeout(60000),
      });
      const { data, errors } = await r.json();
      if (errors || !data?.products.items.length) throw Error(JSON.stringify(errors));
      total = data.products.total_count;
      rows.push(...data.products.items);
      console.log(rows.length, total);
      break;
    } catch (e) {
      if (attempt >= 4) throw e;
      await wait(1500 * attempt);
    }
  }
  await wait(300);
}
await writeFile(dir + "/raw.json", JSON.stringify(rows));
