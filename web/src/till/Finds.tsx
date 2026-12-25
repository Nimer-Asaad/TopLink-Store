import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { Picture } from "../Media";
import { ErrorBox, Modal, toast, useLoad } from "../ui";
import { useAction } from "./shared";

/** صور وشرح لقاهم السيرفر لمنتج من المحل (server/src/business/finds.js). ما بينحفظ إشي إلا بالموافقة */
export interface Find {
  id: number; product_id: number; why: "new" | "all" | "ask"; state: "queued" | "ready" | "none" | "done" | "skipped"; name: string; image_url: string | null; old_about: string | null;
  about: string | null; pictures: { url: string; from: string; fit: "exact" | "kind" }[]; paused?: Paused;
}
type Paused = "day" | "month" | null;
interface Finds { able: boolean; ready: Find[]; total: number; left: number; waiting: number; nothing: string[]; paused: Paused }
const WAIT = { day: "خلص الحد المجاني لليوم، وبنكمّل لحالنا بكرا.", month: "خلص حد البحث المجاني لهاد الشهر، وبنكمّل لحالنا أول الشهر الجاي." };

export function useFinds() {
  const finds = useLoad(() => api.get<Finds>("/finds"), []);
  const { data, reload } = finds;
  // وهو بيدوّر، الصفحة بتلحق عليه
  useEffect(() => {
    if (!data?.waiting) return;
    const t = setTimeout(reload, data.paused ? 60_000 : 5000);
    return () => clearTimeout(t);
  }, [data, reload]);
  return finds;
}

/** الكبسة اللي بتلف ع كل المنتجات: بتبلّش، وبتبيّن وين وصلت، ولما تخلص بتصير "عرض" */
export function FindsBar({ finds, onOpen }: { finds: ReturnType<typeof useFinds>; onOpen: () => void }) {
  const { busy, act } = useAction();
  const d = finds.data;
  if (!d?.able) return null;
  const n = d.ready.length, running = d.left > 0;
  const start = () => act(async () => {
    const { queued } = await api.post<{ queued: number }>("/finds/start", {});
    if (!queued) toast("كل المنتجات اللي بنقدر نلاقي إلها، إلها صورة وشرح");
    finds.reload();
  });
  return (
    <div className="toolbar finds-bar">
      {running ? <button disabled>{d.paused ? "واقف" : "بلف ع المنتجات..."} {d.total - d.left} من {d.total}</button>
        : n > 0 ? <button className="primary" onClick={onOpen}>عرض الصور والشرح ({n})</button>
          : <button disabled={busy} onClick={start}>دوّر صور وشرح للمنتجات الناقصة</button>}
      {running && n > 0 && <button className="primary" onClick={onOpen}>شوف اللي جهز ({n})</button>}
      {running && <progress max={d.total} value={d.total - d.left} aria-label="وين وصل" />}
      {running && <span className="muted">{d.paused ? WAIT[d.paused] : "بتقدر تسكّر الصفحة، وبيكمّل لحاله."}</span>}
      {!running && d.nothing.length > 0 && <details className="muted"><summary>ما لقينا صورة لـ{d.nothing.length}</summary>{d.nothing.join("، ")}. ابعث صورة الإشي أو اكتب اسمه أوضح، وبندوّر من جديد.</details>}
    </div>
  );
}

const pictured = (f: Find) => !!f.image_url && !f.image_url.startsWith("/api/images/part-");
/** اللي عنده جنب اللي لقيناه، وهو بيختار */
function FindCard({ find: f, last, onAnswer }: { find: Find; last: boolean; onAnswer: (changed: boolean) => void }) {
  const { busy, error, act } = useAction();
  // صورة صاحب المحل ما بتتبدّل إلا إذا هو اختار
  const [picked, setPicked] = useState<number[]>(() => (f.pictures.length && (!pictured(f) || (f.why !== "ask" && !f.image_url!.startsWith("/api/product-photo/"))) ? [0] : []));
  // الشرح اللي عنده بضل، والمقترح بيبين جنبه. وإذا لقينا صورة المنتج نفسه، "الصورة للتوضيح" ما بقى إلها لزوم
  const old = f.old_about ?? "";
  const [about, setAbout] = useState(() => (!old ? f.about ?? "" : f.why !== "ask" && f.pictures[0]?.fit === "exact" ? old.replace(/ ?الصورة للتوضيح[^.]*\./, "").trim() : old));
  const changed = !!about.trim() && about.trim() !== old;
  const main = f.pictures[picked[0]];
  const top = useRef<HTMLElement>(null);
  // المنتج اللي بعده بيبلّش من فوق
  useEffect(() => { top.current?.closest(".modal")?.scrollTo(0, 0); }, []);
  const toggle = (i: number) => setPicked(picked.includes(i) ? picked.filter((x) => x !== i) : [...picked, i]);
  const approve = () => act(async () => { await api.post(`/finds/${f.id}/approve`, { pictures: picked, about: changed ? about : "" }); toast("✅ انحفظ"); onAnswer(true); });
  const skip = () => act(async () => { await api.post(`/finds/${f.id}/skip`, {}); onAnswer(true); });
  return (
    <>
      <b ref={top}><bdi>{f.name}</bdi></b>
      <div className="swap-pair">
        <div><div className="mini"><Picture url={f.image_url} name={f.name} /></div><small className="muted">الموجود هسا</small><span>{f.old_about || "بدون شرح"}</span></div>
        <div><div className="mini"><Picture key={main?.url} url={main?.url ?? f.image_url} name={f.name} /></div><small className="muted">{main ? "الصورة الجديدة" : "الصورة بتضل زي ما هي"}</small><span>{about.trim() || f.old_about || "بدون شرح"}</span></div>
      </div>
      {f.pictures.length > 0 && <>
        <p className="muted">اكبس ع الصور اللي بدك ياها. أول وحدة هي الرئيسية.</p>
        <div className="my-photos">
          {f.pictures.map((c, i) => (
            <div key={c.url} className={picked[0] === i ? "main" : ""}>
              <Picture url={c.url} />
              <small className="muted">{c.fit === "exact" ? "شكلها هو نفسه" : "من نفس النوع، للتوضيح"} · <bdi>{c.from}</bdi></small>
              <button type="button" aria-pressed={picked.includes(i)} onClick={() => toggle(i)}>{picked[0] === i ? "✓ الرئيسية" : picked.includes(i) ? "✓ زيادة" : "اختارها"}</button>
            </div>
          ))}
        </div>
      </>}
      <label className="field"><span>الشرح (بتقدر تعدّله، وإذا فضّيته بضل القديم)</span><textarea rows={4} value={about} onChange={(e) => setAbout(e.target.value)} /></label>
      {old && f.about && f.about !== about && <p className="muted">شرح مقترح: <bdi>{f.about}</bdi> <button type="button" onClick={() => setAbout(f.about!)}>حطه بداله</button></p>}
      <ErrorBox error={error} />
      <div className="toolbar">
        <button className="primary" disabled={busy || (!picked.length && !changed)} onClick={approve}>موافق، احفظ</button>
        <button className="danger" disabled={busy} onClick={skip}>ما بدي إياهم</button>
        <button className="ghost" disabled={busy} onClick={() => onAnswer(false)}>{last ? "بعدين" : "بعدين، اللي بعده"}</button>
      </div>
    </>
  );
}

/** كل الجاهزين، واحد ورا الثاني */
export function FindsDialog({ finds, onChange, onClose }: { finds: Find[]; onChange: () => void; onClose: () => void }) {
  // القائمة زي ما كانت أول ما فتح، مشان ما تتحرك وهو بيجاوب
  const [list] = useState(finds);
  const [at, setAt] = useState(0);
  const f = list[at];
  return (
    <Modal title="صور وشرح لقيناهم" onClose={onClose}>
      <div className="twins">
        {list.length > 1 && <small className="muted">{at + 1} من {list.length}</small>}
        <FindCard key={f.id} find={f} last={at + 1 >= list.length} onAnswer={(changed) => { if (changed) onChange(); if (at + 1 < list.length) setAt(at + 1); else onClose(); }} />
      </div>
    </Modal>
  );
}

/** منتج واحد: بيستنى لحد ما السيرفر يلاقي. إذا سكّرها، الجواب بضل بكبسة "عرض" */
export function FindOne({ productId, onChange, onClose }: { productId: number; onChange: () => void; onClose: () => void }) {
  const { data: f, error, reload } = useLoad(() => api.get<Find | null>(`/finds/of/${productId}`), [productId]);
  useEffect(() => {
    if (f?.state !== "queued" || f.paused) return;
    const t = setTimeout(reload, 2000);
    return () => clearTimeout(t);
  }, [f, reload]);
  return (
    <Modal title="صور وشرح للمنتج" onClose={onClose}>
      <div className="twins">
        <ErrorBox error={error} />
        {f?.state === "ready" ? <FindCard key={f.id} find={f} last onAnswer={(changed) => { if (changed) onChange(); onClose(); }} />
          : f && <>
            <b><bdi>{f.name}</bdi></b>
            <p role="status">{f.state === "queued" ? (f.paused ? WAIT[f.paused] : "بدوّر ع صور وبكتب شرح، بياخد لحد دقيقة...") : "ما لقينا إشي أكيد لهاد الاسم. جرّب اكتبه أوضح، مع الماركة والموديل، أو صوّره إنت."}</p>
            <div className="toolbar"><button onClick={onClose}>{f.state === "queued" ? "كمّل لحالك، بشوفهم بعدين" : "تمام"}</button></div>
          </>}
      </div>
    </Modal>
  );
}
