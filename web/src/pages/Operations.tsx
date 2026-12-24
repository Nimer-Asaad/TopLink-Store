import { useEffect, useState, type ReactNode } from "react";
import { Redo2, Undo2, X } from "lucide-react";
import { api } from "../api";
import { ordersChanged } from "../orders";
import { ErrorBox, Skeleton, toast, useLoad } from "../ui";

interface Operation { id: number; side: "" | "shop" | "online"; title: string; detail: string; created_at: string; undone_at: string | null; redo: number | null }
const when = (stamp: string) => new Date(stamp.replace(" ", "T") + "Z").toLocaleString("en-GB", { dateStyle: "short", timeStyle: "short" }).replace(",", "");

export async function undoOperation(id: number, done: string) {
  try {
    await api.post(`/operations/${id}/undo`);
    toast(done);
    window.dispatchEvent(new Event("undone"));
    ordersChanged();
  } catch (e) { toast((e as Error).message); }
}

/** بعد كل عملية: شريط صغير فيه "تراجع". الطلبات إلها شريطها بصفحتها. */
export function UndoBar() {
  const [id, setId] = useState<number | null>(null);
  useEffect(() => {
    const saved = (e: Event) => { const { id, url } = (e as CustomEvent<{ id: number; url: string }>).detail; setId(url.endsWith("/move") && url.startsWith("/customer-orders") ? null : id); };
    window.addEventListener("saved", saved);
    return () => window.removeEventListener("saved", saved);
  }, []);
  useEffect(() => {
    if (!id) return;
    const timer = setTimeout(() => setId(null), 8000);
    return () => clearTimeout(timer);
  }, [id]);
  if (!id) return null;
  return (
    <div className="undo saved" role="status"><span>انحفظت</span>
      <button onClick={() => { setId(null); void undoOperation(id, "تراجعنا عنها"); }}><Undo2 size={17} /> تراجع</button>
      <button aria-label="إخفاء" onClick={() => setId(null)}><X size={17} /></button>
    </div>
  );
}

/** كل اللي انعمل بهاي الجهة، وتراجع عن أي وحدة */
export default function Operations({ side, tabs }: { side: "shop" | "online"; tabs?: ReactNode }) {
  const { data, error } = useLoad(() => api.get<Operation[]>("/operations?side=" + side), [side]);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const act = async (id: number, question: string, done: string) => {
    if (!confirm(question)) return;
    setBusy(true);
    await undoOperation(id, done);
    setBusy(false);
  };
  const rows = data?.filter((o) => `${o.title} ${o.detail}`.includes(q.trim()));
  return (
    <>
      <div className="toolbar"><h1>سجل العمليات</h1>{tabs}<span className="spacer" /><input placeholder="دوّر: فاتورة، اسم، مبلغ" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <p className="muted">غلطت بإشي؟ اكبس "تراجع" جنبه، والكميات والديون والأرباح بترجع زي قبله. وإذا تراجعت بالغلط، اكبس "رجّعها".</p>
      <ErrorBox error={error} />
      {!data && !error && <Skeleton />}
      {rows && !rows.length && <p className="muted">{q ? "ما لقينا إشي" : "لسا ما في عمليات. كل إشي بتعمله من هسا بيطلع هون."}</p>}
      <div className="op-list">
        {rows?.map((o) => (
          <div key={o.id} className={`card op-row${o.undone_at ? " undone" : ""}`}>
            <div><b>{o.title}</b>{o.undone_at && <span className="badge bad">انلغت</span>}<div className="op-detail">{o.detail}</div><small className="muted">{when(o.created_at)}{o.undone_at && ` · انلغت ${when(o.undone_at)}`}</small></div>
            {!o.undone_at ? <button disabled={busy} onClick={() => act(o.id, `تراجع عن: ${o.title} ${o.detail}؟\nإذا انقبض أو اندفع كاش، سوّيه مع الزبون أو المورد.`, "تراجعنا عنها")}><Undo2 size={17} /> تراجع</button>
              : o.redo && <button className="ghost" disabled={busy} onClick={() => act(o.redo!, `نرجّع: ${o.title} ${o.detail}؟`, "رجعت العملية")}><Redo2 size={17} /> رجّعها</button>}
          </div>
        ))}
      </div>
    </>
  );
}
