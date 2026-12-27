import { useEffect, useRef, useState } from "react";
import { api, getKey, sessionLogin } from "./api";
import { Package, Cable, Headphones, BatteryCharging, Smartphone, PlugZap, Shield } from "lucide-react";
import { toast, useLoad } from "./ui";

export function Picture({ url, name = "" }: { url?: string | null; name?: string }) {
  if (!url) {
    const Icon = /كابل|كيبل|cable/i.test(name)
      ? Cable
      : /سماع|buds/i.test(name)
        ? Headphones
        : /بطاري|power bank/i.test(name)
          ? BatteryCharging
          : /شاحن|charger/i.test(name)
            ? PlugZap
            : /حماية|كفر|case/i.test(name)
              ? Shield
              : /iphone|galaxy|هاتف/i.test(name)
                ? Smartphone
                : Package;
    return (
      <div className="picture placeholder">
        <Icon size={38} strokeWidth={1.5} />
      </div>
    );
  }
  if (url?.startsWith("/api/product-photo/")) return <PrivatePicture key={url} url={url} />;
  return <Thumbnail url={url} />;
}

function PrivatePicture({ url }: { url: string }) {
  const [photo, setPhoto] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const controller = new AbortController();
    let source = "";
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        fetch(url, { signal: controller.signal, headers: sessionLogin ? {} : { Authorization: "Bearer " + getKey() } })
          .then(async (res) => {
            if (!res.ok) return;
            const blob = await res.blob();
            if (!controller.signal.aborted) {
              source = URL.createObjectURL(blob);
              setPhoto(source);
            }
          })
          .catch(() => {});
      },
      { rootMargin: "200px" },
    );
    observer.observe(ref.current!);
    return () => {
      observer.disconnect();
      controller.abort();
      if (source) URL.revokeObjectURL(source);
    };
  }, [url]);
  return (
    <div ref={ref}>
      <Thumbnail url={photo} />
    </div>
  );
}
function Thumbnail({ url }: { url?: string | null }) {
  const [failed, setFailed] = useState("");
  return url && failed !== url && /^(blob:|https:\/\/|\/api\/public\/photo\/|\/api\/images\/|\/gallery\/web\/|data:image\/jpeg;base64,)/i.test(url) ? (
    <img
      className="picture"
      alt=""
      decoding="async" loading="lazy"
      referrerPolicy="no-referrer"
      src={url}
      onError={() => setFailed(url)}
    />
  ) : (
    <div className="picture placeholder">
      <Package size={30} />
    </div>
  );
}

/** قص الخلفية: إذا مركّب على السيرفر، وبنتذكر اختيار صاحب المحل */
export function useClean() {
  const { data } = useLoad(() => api.get<{ ready: boolean }>("/photos/clean"));
  const [style,setStyle]=useState(localStorage.getItem("product_style") || "toplink");
  const change=(s:string)=>{localStorage.setItem("product_style",s);setStyle(s);};
  const on:boolean|"toplink"=!!data?.ready && (style==="toplink"?"toplink":style==="white");
  return {ready:!!data?.ready,on,change,style};
}
export const CleanSwitch=({ready,style,change}:ReturnType<typeof useClean>)=>ready?(
  <label>تجهيز الصور الجديدة
    <select value={style} onChange={e=>change(e.target.value)}>
      <option value="toplink">تحسين بالذكاء الاصطناعي · TopLink</option>
      <option value="white">خلفية بيضاء</option>
      <option value="original">بدون تعديل</option>
    </select>
  </label>
):null;

export function Upload({
  onPhoto,
  clean = false,
  camera = false,
  many = 0,
  onBusy,
}: {
  /** كم صورة بيقدر يختار مرة وحدة، وonPhoto بتنادى لكل وحدة */
  many?: number;
  onBusy?: (busy: boolean) => void;
  onPhoto: (s: string) => unknown;
  camera?: boolean;
  clean?: boolean | "toplink";
}) {
  const [busy, setBusy] = useState(false);
  return (
    <input
      type="file"
      accept="image/*"
      multiple={many > 1}
      capture={camera ? "environment" : undefined}
      disabled={busy}
      onChange={async (e) => {
        const chosen = [...(e.target.files ?? [])], files = chosen.slice(0, many || 1);
        e.target.value = "";
        if (!files.length) return;
        if (chosen.length > files.length) toast(`أخذت أول ${files.length} بس، هاد أكثر إشي`);
        onBusy?.(true);
        setBusy(true);
        next: for (const file of files) try {
          const image = await createImageBitmap(file);
          const canvas = document.createElement("canvas");
          const scale = Math.min(1, (camera || clean ? 1280 : 720) / Math.max(image.width, image.height));
          canvas.width = image.width * scale;
          canvas.height = image.height * scale;
          canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
          image.close();
          for (const quality of [0.84, 0.69, 0.5, 0.33]) {
            const photo = canvas.toDataURL("image/jpeg", quality);
            if (photo.length <= 450000) {
              let ready = photo;
              if (clean) try {
                ready = (await api.post<{ photo: string }>("/photos/clean", { photo,style:clean })).photo;
              } catch (e) {
                if(clean==="toplink"){toast("ما زبط تحسين الصورة، جرّب مرة ثانية أو اختار بدون تعديل");continue next;}
                toast(`${(e as Error).message}. حطيت الصورة زي ما هي`);
              }
              await onPhoto(ready);
              continue next;
            }
          }
          throw Error();
        } catch {
          toast("تعذّر تحميل الصورة. جرّب صورة أصغر بصيغة JPG");
        }
        onBusy?.(false);
        setBusy(false);
      }}
    />
  );
}
