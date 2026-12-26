import { useEffect, useState } from "react";
import { Download, Printer } from "lucide-react";
import { api } from "../api";
import { useShop } from "../shop";
import type { Shop } from "../types";
import { ErrorBox, Modal, Skeleton } from "../ui";
import { printPicture } from "./print";
import { localPhone } from "./shared";
import type { Voucher } from "./types";

const TITLES: Record<Voucher["kind"], string> = { out: "سند صرف", in: "سند قبض", return: "سند مرتجع", swap: "سند مرتجع", purchase: "فاتورة شراء" };
const titleOf = (v: Voucher) => TITLES[v.kind] + (v.number ? ` رقم ${v.number}` : "");
const FONT = '"IBM Plex Sans Arabic", "Segoe UI", Tahoma, sans-serif';
const WIDTH = 1080, RIGHT = 1040, LEFT = 40;
const BLUE = "#1559df", INK = "#172441", MUTED = "#4c556c", GREEN = "#087553", TINT = "#eaf0ff", STRIPE = "#f7f9ff";
/** آخر كل عمود من اليمين */
const COUNT = 470, PRICE = 340, SUM = 180;

const loaded = (src: string) => new Promise<HTMLImageElement | null>((done) => { const i = new Image(); i.onload = () => done(i); i.onerror = () => done(null); i.src = src; });

/** ورقة المحل: الشعار ونوعها، مين ومتى، الأصناف، وكيف تغيّر الحساب. البوت بيبعث نفس الشكل عالواتساب. */
async function draw(shop: Shop, v: Voucher): Promise<string> {
  const unit = shop.currency === "شيكل" ? "₪" : shop.currency;
  const plain = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
  const money = (n: number, sign = "") => `${sign && sign + " "}\u2066${plain(n)}\u2069 ${unit}`;
  const [logo] = await Promise.all([loaded("/logo.webp"), ...[400, 700].map((w) => document.fonts.load(`${w} 30px ${FONT}`, "سند 1").catch(() => []))]);
  const canvas = document.createElement("canvas"), c = canvas.getContext("2d")!;
  const paint: (() => void)[] = [];
  let y = 0;

  const box = (color: string, x: number, top: number, w: number, h: number) => paint.push(() => { c.fillStyle = color; c.fillRect(x, top, w, h); });
  const text = (value: string, x: number, base: number, { size = 28, bold = false, color = INK, width = 1000, align = "right" as CanvasTextAlign } = {}) => paint.push(() => {
    c.direction = "rtl"; c.textAlign = align; c.fillStyle = color;
    c.font = `${bold ? 700 : 400} ${size}px ${FONT}`;
    const wide = c.measureText(value).width; // الطويل بيصغر لحد ما يوسع
    if (wide > width) c.font = `${bold ? 700 : 400} ${(size * width) / wide}px ${FONT}`;
    c.fillText(value, x, base);
  });
  /** اسم الصنف على سطرين إذا طويل */
  const wrapped = (name: string, width: number) => {
    c.font = `400 26px ${FONT}`;
    const lines: string[] = [];
    for (const word of name.split(/\s+/)) {
      const last = lines[lines.length - 1];
      if (last !== undefined && (lines.length === 2 || c.measureText(`${last} ${word}`).width <= width)) lines[lines.length - 1] = `${last} ${word}`;
      else lines.push(word);
    }
    return lines;
  };

  box(BLUE, 0, 0, WIDTH, 130);
  if (logo) paint.push(() => { c.save(); c.beginPath(); c.arc(RIGHT - 52, 65, 52, 0, Math.PI * 2); c.clip(); c.drawImage(logo, RIGHT - 104, 13, 104, 104); c.restore(); });
  text(shop.name, RIGHT - 124, 79, { size: 40, bold: true, color: "#fff", width: 520 });
  text(TITLES[v.kind], LEFT, 77, { size: 32, color: "#fff", align: "left", width: 300 });
  text(v.name, RIGHT, 192, { size: 36, bold: true });
  text(v.date.split("-").reverse().join("/"), RIGHT, 240, { color: MUTED });
  const color = v.kind === "purchase" ? INK : GREEN;
  text(titleOf(v) + (v.amount ? ` — ${money(v.amount)}` : ""), RIGHT, 296, { size: 30, bold: true, color });
  y = 322;
  if (v.lines.length) {
    box(TINT, 30, y, 1020, 48);
    text("الصنف", RIGHT - 10, y + 34, { size: 25, color: BLUE });
    for (const [label, x] of [["الكمية", COUNT], ["السعر", PRICE], ["المجموع", SUM]] as const) text(label, x, y + 34, { size: 25, color: BLUE });
    y += 48;
    v.lines.forEach((l, i) => {
      const names = wrapped(l.name, RIGHT - COUNT - 40), h = 54 + (names.length - 1) * 34;
      if (i % 2) box(STRIPE, 30, y, 1020, h);
      names.forEach((n, k) => text(n, RIGHT - 10, y + 36 + k * 34, { size: 26, width: RIGHT - COUNT - 40 }));
      if (l.quantity !== null) text(plain(l.quantity), COUNT, y + 36, { size: 26 });
      if (l.price) text(plain(l.price), PRICE, y + 36, { size: 26, width: 140 });
      if (l.sum) text(plain(l.sum), SUM, y + 36, { size: 26, width: 140 });
      y += h;
    });
    y += 24;
  }
  box(BLUE, 30, y, 1020, 3);
  y += 14;
  const row = (label: string, value: string, tone = INK) => { text(label, RIGHT, y + 40, { color: tone, width: 640 }); text(value, 50, y + 40, { color: tone, align: "left", width: 320 }); y += 54; };
  const final = (label: string, value: string) => { box(TINT, 30, y + 8, 1020, 70); text(label, RIGHT - 10, y + 55, { size: 33, bold: true, color: BLUE, width: 620 }); text(value, 50, y + 55, { size: 35, bold: true, color: BLUE, align: "left", width: 340 }); y += 78; };
  if (v.debt === null) final("المطلوب", "قطع بدالها");
  else {
    // المورد: الرصيد إله عنا. الزبون: الرصيد عليه.
    const customer = v.kind === "in", paid = v.paid ?? 0;
    const balance = (n: number, when: string) => [customer ? (n < 0 ? `رصيدكم ${when} عنا` : `الحساب ${when} عليكم`) : n < 0 ? `رصيدنا ${when} عندكم` : `رصيدكم ${when} عنا`, money(Math.abs(n))] as const;
    const before = v.kind === "purchase" ? v.debt - v.amount + paid + v.discount : v.debt + v.amount + v.discount;
    row(...balance(Math.round(before * 100) / 100, "السابق"));
    row(titleOf(v), money(v.amount, v.kind === "purchase" ? "+" : "−"), color);
    if (v.discount) row("خصم", money(v.discount, "−"), GREEN);
    if (paid) row("دفعة مع الفاتورة", money(paid, "−"), GREEN);
    final(...balance(v.debt, "الحالي"));
  }
  const phone = shop.receipt_phone || shop.store_contact;
  const contact = [phone && `لأي ملاحظة: \u2066${localPhone(phone)}\u2069`, shop.receipt_address].filter(Boolean).join(" · ");
  if (contact) { text(contact, RIGHT, y + 42, { size: 22, color: MUTED }); y += 46; }
  canvas.width = WIDTH; canvas.height = y + 26;
  c.fillStyle = "#fff"; c.fillRect(0, 0, WIDTH, canvas.height);
  for (const step of paint) step();
  return canvas.toDataURL("image/png");
}

/** url بيرجّع الورقة. السند أول مرة بياخد رقمه. */
export function VoucherDialog({ url, onClose }: { url: string; onClose: () => void }) {
  const { me } = useShop();
  const [made, setMade] = useState<{ title: string; src: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const shop = me!.shop;
  useEffect(() => {
    let live = true;
    api.post<Voucher>(url, {}).then(async (v) => { const src = await draw(shop, v); if (live) setMade({ title: titleOf(v), src }); }).catch((e: Error) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [url, shop]);
  return (
    <Modal title={made?.title ?? "لحظة..."} onClose={onClose}>
      <ErrorBox error={error} />
      {!made && !error && <Skeleton />}
      {made && <>
        <img className="voucher-picture" src={made.src} alt={made.title} />
        <div className="toolbar"><button className="primary" onClick={() => printPicture(shop, made.src)}><Printer size={18} /> اطبع</button>
          <button onClick={() => Object.assign(document.createElement("a"), { href: made.src, download: `${made.title}.png` }).click()}><Download size={18} /> نزّل الصورة</button></div>
      </>}
    </Modal>
  );
}
