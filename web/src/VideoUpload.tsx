import { useEffect, useRef, useState } from "react";
import { Trash2 } from "lucide-react";
import { api } from "./api";
import { poster } from "./store/catalog";

type State = { state: "uploading" | "working" | "ready" | "failed"; error?: string; url?: string };
/** قطع أصغر من 1MB بعد التحويل لنص، لأنه السيرفر بيرفض أكبر من هيك */
const PART = 700 * 1024;
const MAX = 300 * 1024 * 1024;
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

const base64 = (blob: Blob) => new Promise<string>((done, fail) => {
  const reader = new FileReader();
  reader.onload = () => done(String(reader.result).split(",")[1] ?? "");
  reader.onerror = () => fail(new Error("ما قدرنا نقرأ الفيديو"));
  reader.readAsDataURL(blob);
});

/** النت بيقطع: كل خطوة بتنعاد كم مرة قبل ما نستسلم */
async function again<T>(work: () => Promise<T>) {
  for (let i = 1; ; i++) try { return await work(); } catch (e) { if (i === 4) throw e; await sleep(1000 * i); }
}

export function VideoUpload({ video, onVideo, onBusy }: { video: string | null; onVideo: (url: string | null) => void; onBusy: (busy: boolean) => void }) {
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const open = useRef(true);
  useEffect(() => { open.current = true; return () => { open.current = false; }; }, []);

  const send = async (file: File) => {
    setError("");
    if (file.size > MAX) return setError(`الفيديو كبير، أكثر إشي ${MAX / 1024 / 1024} ميجا`);
    onBusy(true);
    try {
      const { id } = await api.post<{ id: string }>("/videos", { size: file.size });
      for (let at = 0; at < file.size && open.current; at += PART) {
        setStatus(`برفع الفيديو ${Math.floor((at / file.size) * 100)}%`);
        const data = await base64(file.slice(at, at + PART));
        await again(() => api.post(`/videos/${id}/part`, { at, data }));
      }
      if (!open.current) return;
      setStatus("بجهّز الفيديو، ممكن ياخد دقيقة أو أكثر...");
      let now = await again(() => api.post<State>(`/videos/${id}/finish`, {}));
      while (now.state === "working" && open.current) { await sleep(2000); now = await again(() => api.get<State>("/videos/" + id)); }
      if (!open.current) return;
      if (now.state !== "ready") throw new Error(now.error || "ما زبط الفيديو");
      onVideo(now.url!);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setStatus("");
      onBusy(false);
    }
  };
  if (video) return (
    <div className="my-video">
      <video src={video} poster={poster(video)} controls preload="none" playsInline />
      <button type="button" className="ghost" aria-label="حذف الفيديو" onClick={() => onVideo(null)}><Trash2 size={16} /></button>
    </div>
  );
  return (
    <>
      {status ? <span className="muted" role="status">{status}</span>
        : <input type="file" accept="video/*" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void send(file); }} />}
      {error && <small className="untold">{error}</small>}
    </>
  );
}
