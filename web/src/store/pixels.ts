// تحميل وإرسال أحداث Meta Pixel و TikTok Pixel في واجهة المتجر (فقط عند تفعيلها من الإعدادات)
declare global {
  interface Window {
    fbq?: ((...args: unknown[]) => void) & {
      callMethod?: (...args: unknown[]) => void;
      queue?: unknown[][];
      loaded?: boolean;
      version?: string;
      push?: (...args: unknown[]) => void;
    };
    _fbq?: unknown;
    ttq?: {
      load?: (id: string) => void;
      page?: () => void;
      track?: (event: string, data?: Record<string, unknown>) => void;
      methods?: string[];
      setAndDefer?: (t: unknown, e: string) => void;
      instance?: (id: string) => unknown;
      _i?: Record<string, unknown[]>;
      _t?: Record<string, number>;
      _o?: Record<string, unknown>;
    } & unknown[];
    TiktokAnalyticsObject?: string;
  }
}

const VALID_ID = /^[a-zA-Z0-9_-]{4,64}$/;
const loadedMeta = new Set<string>();
const loadedTikTok = new Set<string>();

function loadScript(src: string, id: string) {
  if (document.getElementById(id)) return;
  const s = document.createElement("script");
  s.id = id;
  s.async = true;
  s.src = src;
  document.head.appendChild(s);
}

export function initPixels(metaId?: string | null, tiktokId?: string | null) {
  const meta = metaId?.trim() || "";
  if (meta && VALID_ID.test(meta) && !loadedMeta.has(meta)) {
    loadedMeta.add(meta);
    if (!window.fbq) {
      const n = function (...args: unknown[]) {
        if (n.callMethod) n.callMethod(...args);
        else n.queue?.push(args);
      } as NonNullable<Window["fbq"]>;
      n.push = n;
      n.loaded = true;
      n.version = "2.0";
      n.queue = [];
      window.fbq = n;
      if (!window._fbq) window._fbq = n;
      loadScript("https://connect.facebook.net/en_US/fbevents.js", "toplink-meta-pixel");
    }
    window.fbq("init", meta);
    window.fbq("track", "PageView");
  }

  const tiktok = tiktokId?.trim() || "";
  if (tiktok && VALID_ID.test(tiktok) && !loadedTikTok.has(tiktok)) {
    loadedTikTok.add(tiktok);
    if (!window.ttq) {
      window.TiktokAnalyticsObject = "ttq";
      const ttq = ([] as unknown as NonNullable<Window["ttq"]>);
      ttq.methods = ["page", "track", "identify", "instances", "debug", "on", "off", "once", "ready", "alias", "group", "enableCookie", "disableCookie"];
      ttq.setAndDefer = (t: unknown, e: string) => {
        (t as Record<string, unknown>)[e] = (...args: unknown[]) => {
          (t as unknown[]).push([e, ...args]);
        };
      };
      for (const m of ttq.methods) ttq.setAndDefer(ttq, m);
      ttq.instance = (t: string) => {
        const e = (ttq._i?.[t] || []) as unknown[];
        for (const m of ttq.methods || []) ttq.setAndDefer?.(e, m);
        return e;
      };
      ttq.load = (id: string) => {
        ttq._i = ttq._i || {};
        ttq._i[id] = [];
        ttq._t = ttq._t || {};
        ttq._t[id] = +new Date();
        ttq._o = ttq._o || {};
        ttq._o[id] = {};
        loadScript(`https://analytics.tiktok.com/i18n/pixel/events.js?sdkid=${encodeURIComponent(id)}&lib=ttq`, "toplink-tiktok-pixel");
      };
      window.ttq = ttq;
    }
    window.ttq.load?.(tiktok);
    window.ttq.page?.();
  }
}

export type PixelEventName = "ViewContent" | "AddToCart" | "InitiateCheckout" | "Purchase";

export function trackPixel(
  event: PixelEventName,
  data: { id?: string; name?: string; value?: number; currency?: string; items?: number } = {},
) {
  const currency = !data.currency || /شيكل|₪/.test(data.currency) ? "ILS" : data.currency;
  const value = typeof data.value === "number" ? Number((data.value / 100).toFixed(2)) : undefined;
  const payload: Record<string, unknown> = {
    ...(data.id ? { content_ids: [data.id], content_type: "product" } : {}),
    ...(data.name ? { content_name: data.name } : {}),
    ...(value !== undefined ? { value, currency } : {}),
    ...(data.items !== undefined ? { num_items: data.items } : {}),
  };
  try {
    window.fbq?.("track", event, payload);
  } catch {}
  try {
    const ttName = event === "Purchase" ? "CompletePayment" : event;
    window.ttq?.track?.(ttName, payload);
  } catch {}
}
