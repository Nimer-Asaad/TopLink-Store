// اتصال بالسيرفر: كل طلب بيحمل مفتاح المحل (بينحفظ بالمتصفح بعد الدخول)
// البناء للموقع بيطلع باسم مستخدم وكلمة سر لحاله، لأن نسيان الإعداد بيقفل الإدارة على صاحبها
export const sessionLogin = (import.meta.env.VITE_SESSION_LOGIN ?? String(import.meta.env.PROD)) === "true";
export const googleAdmin = import.meta.env.VITE_GOOGLE_ADMIN === "true";
const KEY = "pos_api_key";
export const getKey = () => localStorage.getItem(KEY) || "";
export const setKey = (k: string) => localStorage.setItem(KEY, k);
export const clearKey = () => localStorage.removeItem(KEY);

export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api${url}`, {
    method,
    headers: { ...(sessionLogin ? {} : {Authorization: `Bearer ${getKey()}`}), "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error || `خطأ ${res.status}`, res.status);
  const done = Number(res.headers.get("X-Undo"));
  if (done) window.dispatchEvent(new CustomEvent("saved", { detail: { id: done, url } }));
  return data as T;
}

export const api = {
  get: <T>(url: string) => req<T>("GET", url),
  post: <T>(url: string, body?: unknown) => req<T>("POST", url, body ?? {}),
  patch: <T>(url: string, body: unknown) => req<T>("PATCH", url, body),
  del: <T>(url: string) => req<T>("DELETE", url),
};
