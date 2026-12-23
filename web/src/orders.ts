import { useEffect, useState } from "react";
import { api } from "./api";
import type { CustomerOrder } from "./types";
import { toast } from "./ui";

/** بعد كل تغيير بالطلبات، مشان الرقم بالقائمة يتحدث فوراً */
export const ordersChanged = () => window.dispatchEvent(new Event("orders"));

/** عدد الطلبات اللي بتستنى تأكيد، مع تنبيه لما يوصل طلب جديد */
export function usePendingOrders(signedIn: boolean, quiet = false) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!signedIn) return;
    let latest: number | null = null;
    const load = async () => {
      try {
        const orders = await api.get<CustomerOrder[]>("/customer-orders?status=pending");
        const newest = orders[0]?.id ?? 0;
        if (!quiet && latest !== null && newest > latest) toast("🛒 وصل طلب جديد");
        latest = Math.max(latest ?? 0, newest);
        setCount(orders.length);
      } catch {
        /* المحاولة الجاية بعد نص دقيقة */
      }
    };
    void load();
    const timer = setInterval(load, 30000);
    window.addEventListener("orders", load);
    return () => {
      clearInterval(timer);
      window.removeEventListener("orders", load);
    };
  }, [signedIn, quiet]);
  return count;
}
