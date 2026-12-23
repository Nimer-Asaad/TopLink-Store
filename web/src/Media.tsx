import { useEffect, useRef, useState } from "react";
import { getKey, sessionLogin } from "./api";
import { Package, Cable, Headphones, BatteryCharging, Smartphone, PlugZap, Shield } from "lucide-react";
import { Modal, toast } from "./ui";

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
  return url && failed !== url && /^(blob:|https:\/\/|\/api\/public\/photo\/|\/api\/images\/|data:image\/jpeg;base64,)/i.test(url) ? (
    <img
      className="picture"
      alt=""
      loading="lazy"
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

export function Upload({
  onPhoto,
  camera = false,
  onBusy,
}: {
  onBusy?: (busy: boolean) => void;
  onPhoto: (s: string) => void;
  camera?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <input
      type="file"
      accept="image/*"
      capture={camera ? "environment" : undefined}
      disabled={busy}
      onChange={async (e) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (!file) return;
        onBusy?.(true);
        setBusy(true);
        try {
          const image = await createImageBitmap(file);
          const canvas = document.createElement("canvas");
          const scale = Math.min(1, (camera ? 1280 : 720) / Math.max(image.width, image.height));
          canvas.width = image.width * scale;
          canvas.height = image.height * scale;
          canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
          image.close();
          for (const quality of [0.84, 0.69, 0.5, 0.33]) {
            const photo = canvas.toDataURL("image/jpeg", quality);
            if (photo.length <= 450000) {
              onPhoto(photo);
              return;
            }
          }
          throw Error();
        } catch {
          toast("تعذّر تحميل الصورة. جرّب صورة أصغر بصيغة JPG");
        } finally {
          onBusy?.(false);
          setBusy(false);
        }
      }}
    />
  );
}

export function Scanner({ close, scan }: { close: () => void; scan: (value: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState("");
  const listener = useRef(scan);
  listener.current = scan;
  useEffect(() => {
    let ended = false,
      controls: { stop: () => void } | undefined;
    async function start() {
      try {
        const { BrowserMultiFormatReader } = await import("@zxing/browser");
        if (ended) return;
        controls = await new BrowserMultiFormatReader().decodeFromConstraints(
          { video: { facingMode: { ideal: "environment" } } },
          video.current!,
          (result, _, reader) => {
            if (result && !ended) {
              ended = true;
              reader.stop();
              listener.current(result.getText());
            }
          },
        );
        if (ended) controls.stop();
      } catch {
        if (!ended) setError("تعذّر فتح الكاميرا. تأكّد من إذن الكاميرا واتصال HTTPS.");
      }
    }
    start();
    return () => {
      ended = true;
      controls?.stop();
    };
  }, []);
  return (
    <Modal title="وجّه الكاميرا نحو الباركود" onClose={close}>
      {error || <video ref={video} playsInline muted style={{ width: "100%" }} />}
    </Modal>
  );
}
