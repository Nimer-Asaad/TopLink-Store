import { useEffect, useState } from "react";
import { Download, Printer } from "lucide-react";
import { api } from "../api";
import { useShop } from "../shop";
import type { Shop } from "../types";
import { ErrorBox, Modal, Skeleton } from "../ui";
import { printPicture } from "./print";
import type { Voucher } from "./types";

const TITLES: Record<Voucher["kind"], string> = { out: "سند صرف", in: "سند قبض", return: "سند مرتجع", swap: "سند مرتجع" };
const FONT = '"IBM Plex Sans Arabic", "Segoe UI", Tahoma, sans-serif';
const WIDTH = 1080, RIGHT = WIDTH - 80, LEFT = 80, ROW = 92, INK = "#17201c", MUTED = "#5a6660", RULE = "#d9dfdc";

/** نفس شكل السند اللي بيبعثه البوت عالواتساب */
async function draw(shop: Shop, v: Voucher): Promise<string> {
  const sum = (n: number) => `${n.toFixed(2)} ${shop.currency === "₪" ? "شيكل" : shop.currency}`;
  const back = v.kind === "return" || v.kind === "swap";
  const rows: { label: string; value: string; long?: boolean }[] = [
    { label: back ? "رجّعنا إلى" : v.kind === "in" ? "استلمنا من" : "دفعنا إلى", value: v.name },
    ...v.lines.map((l) => ({ label: l.text, value: l.sum ? sum(l.sum) : "", long: true })),
    ...(back && !v.amount ? [] : [{ label: back ? "المجموع" : "المبلغ", value: sum(v.amount) }]),
    ...(v.discount ? [{ label: "خصم", value: sum(v.discount) }] : []),
    { label: "التاريخ", value: v.date.split("-").reverse().join("/") },
    ...(v.kind === "swap" ? [{ label: "المطلوب", value: "قطع بدالها" }] : []),
    ...(v.debt === null ? [] : [{ label: v.debt < 0 ? (v.kind === "in" ? "رصيد إله عنا" : "رصيد إلنا عنده") : v.kind === "in" ? "الباقي عليه" : "الباقي إله", value: sum(Math.abs(v.debt)) }]),
  ];
  await Promise.all([400, 700].map((w) => document.fonts.load(`${w} 40px ${FONT}`, "سند 1"))).catch(() => {});
  const canvas = document.createElement("canvas"), top = 290;
  canvas.width = WIDTH; canvas.height = top + rows.length * ROW + 40;
  const c = canvas.getContext("2d")!;
  c.fillStyle = "#fff"; c.fillRect(0, 0, WIDTH, canvas.height);
  c.fillStyle = INK; c.fillRect(0, 0, WIDTH, 14);
  c.direction = "rtl"; c.textAlign = "right";
  // النص الطويل بيصغر لحد ما يوسع
  const write = (text: string, right: number, y: number, size: number, weight: number, color: string, width: number, align: CanvasTextAlign = "right") => {
    c.font = `${weight} ${size}px ${FONT}`;
    const wide = c.measureText(text).width;
    if (wide > width) c.font = `${weight} ${(size * width) / wide}px ${FONT}`;
    c.fillStyle = color; c.textAlign = align; c.fillText(text, right, y);
  };
  write(shop.name, RIGHT, 110, 58, 700, INK, RIGHT - LEFT);
  write(`${TITLES[v.kind]} رقم ${v.number}`, RIGHT, 185, 42, 700, INK, RIGHT - LEFT);
  rows.forEach(({ label, value, long }, i) => {
    const y = top + i * ROW;
    c.fillStyle = RULE; c.fillRect(LEFT, y - 58, RIGHT - LEFT, 2);
    if (long) { write(label, RIGHT, y, 36, 400, INK, 630); write(value, LEFT, y, 36, 700, INK, 270, "left"); }
    else { write(label, RIGHT, y, 32, 400, MUTED, 230); write(value, RIGHT - 250, y, 40, 700, INK, RIGHT - 250 - LEFT); }
  });
  return canvas.toDataURL("image/png");
}

/** url بيرجّع السند، وأول مرة بيعطيه رقمه */
export function VoucherDialog({ url, onClose }: { url: string; onClose: () => void }) {
  const { me } = useShop();
  const [made, setMade] = useState<{ title: string; src: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const shop = me!.shop;
  useEffect(() => {
    let live = true;
    api.post<Voucher>(url, {}).then(async (v) => { const src = await draw(shop, v); if (live) setMade({ title: `${TITLES[v.kind]} رقم ${v.number}`, src }); }).catch((e: Error) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [url, shop]);
  return (
    <Modal title={made?.title ?? "السند"} onClose={onClose}>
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
