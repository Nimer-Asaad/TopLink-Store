import { useEffect } from "react";
import { api } from "../api";
import type { BotReplies as Replies } from "../types";
import { ErrorBox, Skeleton, useLoad } from "../ui";

const EVERY = 60_000;

/** كم رد بعث البوت هالشهر من اللي Meta بتعطيهم ببلاش */
export function BotReplies() {
  const { data, error, reload } = useLoad(() => api.get<Replies>("/admin/bot/replies"));
  useEffect(() => {
    const timer = setInterval(() => { if (!document.hidden) reload(); }, EVERY);
    return () => clearInterval(timer);
  }, [reload]);
  return (
    <div className="card">
      <h3>🤖 ردود البوت</h3>
      <ErrorBox error={error} />
      {!data && !error && <Skeleton />}
      {data && <Usage {...data} />}
    </div>
  );
}

function Usage({ month, count, free, warn_at, paid_news }: Replies) {
  // 100% بس لما يخلصوا عن جد
  const percent = Math.floor((count / free) * 100);
  const level = count >= warn_at[1]! ? "full" : count >= warn_at[0]! ? "near" : "";
  return (
    <>
      <div className="usage-head">
        <b>هالشهر · <span className="usage-count">{count} من {free}</span></b>
        <span className="muted">بيتجدد 1/{(Number(month.slice(5)) % 12) + 1}</span>
        <b>{percent}%</b>
      </div>
      <div className={"usage-bar " + level} role="progressbar" aria-label="ردود البوت هالشهر" aria-valuemin={0} aria-valuemax={free} aria-valuenow={Math.min(count, free)}>
        <span style={{ width: Math.min(percent, 100) + "%" }} />
        {warn_at.map((at) => <i key={at} style={{ insetInlineStart: (at / free) * 100 + "%" }} />)}
      </div>
      <small className="muted">
        {count < free ? `ضايل ${free - count} رد ببلاش. البوت بينبهك ع الواتساب عند ${warn_at.join(" وعند ")}.` : "خلصوا الردود اللي ببلاش."}
        {" "}بعدهم كل 100 رد حوالي 2.5 شيكل من <a href="https://business.facebook.com/latest/billing_hub/" target="_blank" rel="noopener noreferrer">بطاقتك عند Meta</a>، وبدون بطاقة الردود ما بتوصل لحد أول الشهر.
        {" "}رسائل الزباين بعد 24 ساعة {paid_news ? "شغالة" : "مطفية"}، وبتتغير من <a href="https://tigerx-ai.ovimobile.net/dashboard#settings" target="_blank" rel="noopener noreferrer">إعدادات البوت</a>.
      </small>
    </>
  );
}
