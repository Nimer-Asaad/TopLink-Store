import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { api, clearKey, getKey } from "./api";
import type { Me } from "./types";

interface Ctx { me: Me | null; refresh: () => Promise<void>; logout: () => void; loaded: boolean }
const ShopCtx = createContext<Ctx>({ me: null, refresh: async () => {}, logout: () => {}, loaded: false });

export function ShopProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [loaded, setLoaded] = useState(false);
  const refresh = async () => {
    if (!getKey()) { setMe(null); setLoaded(true); return; }
    try { setMe(await api.get<Me>("/me")); } catch { setMe(null); clearKey(); }
    setLoaded(true);
  };
  useEffect(() => { refresh(); }, []);
  const logout = () => { clearKey(); setMe(null); };
  return <ShopCtx.Provider value={{ me, refresh, logout, loaded }}>{children}</ShopCtx.Provider>;
}

export const useShop = () => useContext(ShopCtx);
