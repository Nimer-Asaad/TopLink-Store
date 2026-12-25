import { useEffect, useState } from "react";
import { api } from "../api";

/** بعد كل تغيير بالنواقص، مشان الرقم بالقائمة يتحدث فوراً */
export const wantedChanged = () => window.dispatchEvent(new Event("wanted"));

/** كم إشي ناقص ولسا ما انطلب. كل بيع ممكن يخلّص منتج، فبيتحدث بعد كل حفظ. */
export function useWantedCount(on: boolean) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!on) return;
    const load = () => void api.get<{ count: number }>("/pos/wanted/count").then((r) => setCount(r.count), () => { /* المحاولة الجاية */ });
    load();
    const timer = setInterval(load, 60000), events = ["wanted", "saved", "undone"];
    events.forEach((e) => window.addEventListener(e, load));
    return () => { clearInterval(timer); events.forEach((e) => window.removeEventListener(e, load)); };
  }, [on]);
  return count;
}
