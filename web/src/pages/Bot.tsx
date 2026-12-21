import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { useShop } from "../shop";
import type { Outbox, Supplier } from "../types";
import { ErrorBox, useLoad } from "../ui";

interface Conv { id: number; phone: string; role: string; last_at: string; message_count: number; name: string | null }
interface Msg { who: "me" | "bot"; text: string }

export default function Bot() {
  const { me } = useShop();
  const { data: suppliers } = useLoad(() => api.get<Supplier[]>("/suppliers"));
  const { data: outbox, reload: reloadOut } = useLoad(() => api.get<Outbox[]>("/bot/outbox"));
  const { data: convs, reload: reloadConvs } = useLoad(() => api.get<Conv[]>("/bot/conversations"));
  const [phone, setPhone] = useState(me?.shop.owner_phone || "");
  const [text, setText] = useState("");
  const [chat, setChat] = useState<Msg[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [view, setView] = useState<{ title: string; messages: { role: string; text: string; created_at: string }[] } | null>(null);
  const logRef = useRef<HTMLDivElement>(null);
  useEffect(() => { logRef.current?.scrollTo(0, 1e9); }, [chat]);
  useEffect(() => { const t = setInterval(reloadOut, 5000); return () => clearInterval(t); }, [reloadOut]);

  const who = (p: string) => p === me?.shop.owner_phone ? "👑 صاحب المحل" : suppliers?.find((s) => s.phone === p)?.name || p;
  const send = async () => {
    if (!text.trim()) return;
    const t = text; setText(""); setChat((c) => [...c, { who: "me", text: t }]); setBusy(true); setErr(null);
    try {
      const r = await api.post<{ reply: string }>("/bot/simulate", { phone, text: t });
      setChat((c) => [...c, { who: "bot", text: r.reply }]); reloadOut(); reloadConvs();
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };

  return (
    <>
      <h1>🤖 البوت (واتساب / تيليغرام)</h1>
      <div className="grid cols-2">
        <div className="card">
          <h3>محاكي — احكي مع البوت كأنك...</h3>
          <div className="row" style={{ marginBottom: 8 }}>
            <select value={phone} onChange={(e) => { setPhone(e.target.value); setChat([]); }}>
              <option value={me?.shop.owner_phone}>👑 صاحب المحل</option>
              {suppliers?.filter((s) => s.phone).map((s) => <option key={s.id} value={s.phone!}>🚚 {s.name}</option>)}
              <option value="970599111222">🙋 زبون تجربة</option>
            </select>
            <input value={phone} onChange={(e) => { setPhone(e.target.value); setChat([]); }} dir="ltr" />
          </div>
          <div className="chat" ref={logRef}>
            {chat.map((m, i) => <div key={i} className={`bubble ${m.who}`}>{m.text}</div>)}
            {busy && <div className="bubble bot muted">…بيكتب</div>}
          </div>
          <ErrorBox error={err} />
          <form className="row" style={{ marginTop: 8 }} onSubmit={(e) => { e.preventDefault(); send(); }}>
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder="مثال: بعت شاحن ايفون بـ 45" />
            <button className="primary" style={{ flex: 0 }} disabled={busy}>إرسال</button>
          </form>
          <p className="muted">البوت بيستعمل Claude — لازم ANTHROPIC_API_KEY بالسيرفر.</p>
        </div>
        <div className="card">
          <h3>📤 الرسايل الطالعة (إشعارات، رسايل للزباين والتجار)</h3>
          <div className="grid" style={{ maxHeight: 520, overflowY: "auto" }}>
            {(outbox || []).map((o) => (
              <div key={o.id} className="outbox-item">
                <div className="row"><b>← {who(o.to_phone)}</b><span className={`badge ${o.status === "failed" ? "bad" : ""}`} style={{ flex: 0 }}>{o.status}</span></div>
                {o.text}{o.error && <div className="error">{o.error}</div>}
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="card" style={{ marginTop: 12 }}>
        <h3>المحادثات</h3>
        <table><tbody>{(convs || []).map((c) => (
          <tr key={c.id} className="clickable" onClick={async () => {
            const r = await api.get<{ messages: { role: string; text: string; created_at: string }[] }>(`/bot/conversations/${c.id}`);
            setView({ title: `${c.name || ""} ${c.phone}`, messages: r.messages });
          }}>
            <td>{c.name || who(c.phone)}</td><td dir="ltr">{c.phone}</td><td><span className="badge">{c.role}</span></td><td>{c.message_count} رسالة</td><td className="muted">{c.last_at}</td>
          </tr>
        ))}</tbody></table>
      </div>
      {view && (
        <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && setView(null)}>
          <div className="modal wide"><div className="modal-head"><h3>{view.title}</h3><button className="ghost" onClick={() => setView(null)}>✕</button></div>
            <div className="chat">{view.messages.map((m, i) => <div key={i} className={`bubble ${m.role === "user" ? "me" : "bot"}`}>{m.text}</div>)}</div>
          </div>
        </div>
      )}
    </>
  );
}
