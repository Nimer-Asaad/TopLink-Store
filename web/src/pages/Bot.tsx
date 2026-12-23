import { useState } from "react";
import { api } from "../api";
import type { BotConversation, BotMessage } from "../types";
import { ErrorBox, Modal, Skeleton, useLoad } from "../ui";

const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { dateStyle: "short", timeStyle: "short" });
const WHO = { customer: "الزبون", bot: "البوت", owner: "أنت" };

function Chat({ of, close }: { of: BotConversation; close: () => void }) {
  const { data, error } = useLoad(() => api.get<{ messages: BotMessage[] }>("/admin/bot/conversations/" + encodeURIComponent(of.id)), [of.id]);
  return (
    <Modal title={of.name || of.phone} onClose={close}>
      <p className="contact">
        <a href={"https://wa.me/" + of.phone.replace(/\D/g, "")} target="_blank" rel="noopener noreferrer">افتح المحادثة بالواتساب · <bdi dir="ltr">{of.phone}</bdi></a>
      </p>
      <ErrorBox error={error} />
      {!data && !error && <Skeleton />}
      {data && (
        <div className="chat" ref={(el) => { el?.scrollTo(0, el.scrollHeight); }}>
          {data.messages.map((x, i) => (
            <div key={i} className={"bubble " + (x.from === "customer" ? "me" : "bot")}>
              <small className="muted">{WHO[x.from]} · {when(x.at)}</small><br />{x.text}
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}

export default function Bot() {
  const { data, error, reload } = useLoad(() => api.get<BotConversation[]>("/admin/bot/conversations"));
  const [open, setOpen] = useState<BotConversation | null>(null);
  const [q, setQ] = useState("");
  const rows = data?.filter((c) => [c.name, c.phone, c.last_text].join(" ").toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <>
      <div className="toolbar"><h1>🤖 محادثات البوت</h1><span className="spacer" /><input placeholder="بحث بالاسم أو الرقم" value={q} onChange={(e) => setQ(e.target.value)} /><button onClick={reload}>تحديث</button></div>
      <ErrorBox error={error} />
      {!data && !error && <Skeleton />}
      {rows && !rows.length && <p className="muted">ما في محادثات</p>}
      <div className="grid">
        {rows?.map((c) => (
          <button key={c.id} className="card talk" onClick={() => setOpen(c)}>
            <span className="toolbar">
              <b>{c.name || <bdi dir="ltr">{c.phone}</bdi>}</b>
              {c.order_id !== null && <span className="badge good">طلب #{c.order_id}</span>}
              <span className="spacer" /><small className="muted">{c.messages} رسالة · {when(c.last_at)}</small>
            </span>
            <span className="muted last">{c.last_text}</span>
          </button>
        ))}
      </div>
      {open && <Chat of={open} close={() => setOpen(null)} />}
    </>
  );
}
