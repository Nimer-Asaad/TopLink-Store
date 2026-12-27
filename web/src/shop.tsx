import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { api, clearKey, getKey, googleAdmin, sessionLogin } from "./api";
import { call } from "./store/catalog";
import type { Me } from "./types";

interface Ctx { me: Me | null; refresh: () => Promise<void>; logout: () => void; loaded: boolean }
const ShopCtx = createContext<Ctx>({ me: null, refresh: async () => {}, logout: () => {}, loaded: false });

export function ShopProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [loaded, setLoaded] = useState(false);
  const refresh = async () => {
    if (!sessionLogin && !getKey()) { setMe(null); setLoaded(true); return; }
    try { setMe(await api.get<Me>("/me")); } catch { setMe(null); clearKey(); }
    setLoaded(true);
  };
  useEffect(() => { refresh(); }, []);
  const logout = async () => {
    if (sessionLogin) {
      try { await api.post("/logout"); }
      catch (e) { if ((e as {status?:number}).status !== 401) { alert("تعذّر تسجيل الخروج، حاول مرة ثانية"); return; } }
    }
    // الدخول بجوجل إله جلسة لحالها، فبنسكّر الاثنتين دايماً
    if (sessionLogin || googleAdmin) {
      try { await call("customer/owner-logout", {}); }
      catch { alert("تعذّر تسجيل الخروج، حاول مرة ثانية"); return; }
    }
    clearKey();
    // بعد الخروج: صفحة المتجر، مش صفحة دخول الإدارة
    window.location.replace("/");
  };
  return <ShopCtx.Provider value={{ me, refresh, logout, loaded }}>{children}</ShopCtx.Provider>;
}

export const useShop = () => useContext(ShopCtx);
