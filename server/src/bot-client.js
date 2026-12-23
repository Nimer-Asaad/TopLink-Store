// محادثات وأرقام بوت الواتساب الخارجي، لصفحة الإدارة. السر بيضل على السيرفر.
import { config } from "./config.js";

export async function askBot(path, query = {}) {
  const fail = (message) => Object.assign(new Error(message), { status: 503 });
  if (!config.storeOrdersUrl || !config.storeBotKey) throw fail("البوت مش مربوط بالمتجر");
  const url = new URL("/store-admin/" + path, config.storeOrdersUrl);
  for (const [k, v] of Object.entries(query)) if (v) url.searchParams.set(k, v);
  try {
    const res = await fetch(url, { headers: { Authorization: "Bearer " + config.storeBotKey }, redirect: "error", signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error("HTTP " + res.status);
    return await res.json();
  } catch (e) {
    console.error("askBot:", path, e.message);
    throw fail("ما قدرنا نوصل للبوت هسا. جرّب بعد شوي.");
  }
}
