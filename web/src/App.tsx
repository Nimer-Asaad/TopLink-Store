import { lazy, Suspense, useEffect, useLayoutEffect, useState } from "react";
import { BarChart3, HandCoins, ClipboardList, Globe, ReceiptText, ScanBarcode, Store as Shop, Truck, Users, Wrench, Home, ShoppingBag, ShoppingCart, Package, ExternalLink, Bot as Robot, Settings as Gear, History, ListTodo, Sun, Moon, Menu } from "lucide-react";
import { Skeleton } from "./ui";
import { useLocation, Link, NavLink, Navigate, Route, Routes, useNavigate } from "react-router-dom";
import { api, googleAdmin, sessionLogin, setKey } from "./api";
import { useShop } from "./shop";
import Admin from "./pages/Admin";
import Inventory from "./pages/Inventory";
import Bot from "./pages/Bot";
import Settings from "./pages/Settings";
import Orders from "./pages/Orders";
import StoreAnalytics from "./pages/StoreAnalytics";
import StoreBanner from "./pages/StoreBanner";
import StoreAccounts from "./pages/StoreAccounts";
import { StoreFront } from "./store/Store";
import Operations, { UndoBar } from "./pages/Operations";
import { WaitingPayments } from "./WaitingPayments";
import { usePendingOrders } from "./orders";
import { useWantedCount } from "./till/useWanted";

const NAV = [
  ["/", Home, "الرئيسية"], ["/orders", ShoppingBag, "الطلبات"], ["/bot", Robot, "محادثات البوت"], ["/products", Package, "المنتجات"], ["/accounts", HandCoins, "حسابات الموردين"], ["/reports", BarChart3, "التقارير"], ["/history", History, "سجل العمليات"], ["/settings", Gear, "الإعدادات"],
] as const;
const ANALYTICS = ["/store-analytics", BarChart3, "إحصائيات المتجر"] as const;
// شاشات المحل بتنزل لحالها، مشان ما تثقّل المتجر على الزبون
const Till = lazy(() => import("./till/Till"));
const Repairs = lazy(() => import("./till/Repairs"));
const Invoices = lazy(() => import("./till/Invoices"));
const Customers = lazy(() => import("./till/Customers"));
const Suppliers = lazy(() => import("./till/Suppliers"));
const Purchases = lazy(() => import("./till/Purchases"));
const Services = lazy(() => import("./till/Services"));
const Reports = lazy(() => import("./till/Reports"));
const OnlineReport = lazy(() => import("./till/OnlineReport"));
const OnlineAccounts = lazy(() => import("./till/OnlineAccounts"));
const Accounts = lazy(() => import("./till/Accounts"));
const Count = lazy(() => import("./till/Count"));
const WantedPage = lazy(() => import("./till/Wanted"));
const ShopHistory = lazy(() => import("./till/Day"));
const Move = lazy(() => import("./till/Move"));
/** وضع المحل: كل صفحاته تحت /shop */
const SHOP_NAV = [
  ["/shop", ScanBarcode, "نقطة البيع"], ["/shop/repairs", Wrench, "الصيانة"], ["/shop/invoices", ReceiptText, "فواتير المبيعات"], ["/shop/customers", Users, "الزبائن والديون"], ["/shop/suppliers", Truck, "الموردين"], ["/shop/purchases", ShoppingCart, "فواتير المشتريات"],
  ["/shop/wanted", ListTodo, "النواقص"], ["/shop/services", ClipboardList, "جرد الخدمات"], ["/shop/products", Package, "المنتجات"], ["/shop/accounts", HandCoins, "الحسابات والمصاريف"], ["/shop/reports", BarChart3, "التقارير"], ["/shop/history", History, "سجل العمليات"], ["/shop/settings", Gear, "الإعدادات"],
] as const;
const MODE = "admin_mode";

function Login() {
  const { refresh } = useShop();
  const [name,setName] = useState("");
  const [key, setK] = useState("");
  const [err, setErr] = useState("");
  const location = useLocation();
  const googleFailed = new URLSearchParams(location.search).get("admin") === "error";
  const ownerLogin = "/api/public/customer/google/owner";
  useEffect(() => {
    if (googleAdmin && !googleFailed) window.location.replace(ownerLogin);
  }, [googleFailed]);
  if (googleAdmin && !googleFailed) return <Skeleton />;
  if (googleAdmin) return (
    <main className="customer-auth">
      <section className="customer-auth-card" aria-labelledby="owner-login-title">
        <Link className="customer-auth-back" to="/">الرجوع للمتجر</Link>
        <img className="customer-auth-logo" src="/logo.webp" alt="TopLink Store" />
        <h1 id="owner-login-title">دخول إدارة المحل</h1>
        <p className="error" role="alert">تعذّر الدخول. اختَر حساب Google المخصص للإدارة.</p>
        <a className="customer-google" href={ownerLogin}>جرّب الدخول باستخدام Google مرة ثانية</a>
      </section>
    </main>
  );
  return (
    <main className="customer-auth">
      <form className="customer-auth-card" onSubmit={async (e) => {
        e.preventDefault();
        if (sessionLogin) {
          try { await api.post("/login",{name:name.trim(),password:key}); }
          catch (e) {
            const status = (e as {status?:number}).status;
            setErr(status===401?"اسم المستخدم أو كلمة المرور غير صحيحة":status===429?"محاولات كثيرة، حاول بعد قليل":"تعذّر الاتصال بالخادم");
            return;
          }
        } else setKey(key.trim());
        await refresh();
        setErr(sessionLogin?"تعذّر فتح حساب المحل":"المفتاح غلط — جرّب مرة ثانية");
      }}>
        <Link className="customer-auth-back" to="/">الرجوع للمتجر</Link>
        <img className="customer-auth-logo" src="/logo.webp" alt="TopLink Store"/>
        <h1>دخول إدارة المحل</h1>
        <div className="customer-auth-form">
          {sessionLogin && <label>اسم المستخدم
            <input autoFocus required autoComplete="username" value={name} onChange={e=>setName(e.target.value)}/>
          </label>}
          <label>{sessionLogin ? "كلمة المرور" : "مفتاح المحل"}
            <input type="password" required autoFocus={!sessionLogin} autoComplete="current-password" value={key} onChange={(e) => setK(e.target.value)} />
          </label>
          {err && <div className="error" role="alert">{err}</div>}
          <button className="primary">دخول الإدارة</button>
        </div>
      </form>
    </main>
  );
}

export default function App() {
  const { me, loaded, logout } = useShop();
  const [open, setOpen] = useState(false);
  const pending=usePendingOrders(!!me);
  const location=useLocation();
  const inShop=/^\/shop(\/|$)/.test(location.pathname);
  const missing=useWantedCount(!!me&&inShop);
  // الجهاز اللي بالمحل بيفتح دغري على نقطة البيع
  const nav=useNavigate();
  useEffect(() => {
    if (me && localStorage.getItem(MODE) === "shop" && location.pathname === "/" && !location.search) {
      nav("/shop", { replace: true });
    }
  }, [me, location.pathname, location.search, nav]);
  const enter=(mode:string)=>{localStorage.setItem(MODE,mode);setOpen(false)};
  const [dark,change]=useState(localStorage.getItem("theme")==="dark");
  // الوضع العاتم لصفحة الإدارة بس، والمتجر وتسجيل الدخول فاتحين دايماً
  useLayoutEffect(()=>{document.documentElement.dataset.theme=me&&dark?"dark":"light"},[me,dark]);
  useLayoutEffect(()=>()=>{document.documentElement.dataset.theme="light"},[]);
  if (!loaded) return <Skeleton/>;
  // الزائر بيشوف المتجر على الصفحة الرئيسية، وأي صفحة ثانية بتطلب تسجيل دخول
  if (!me) return location.pathname === "/" ? <StoreFront closed={<Login />} /> : <Login />;
  // رابط منتج من البوت: بينفتح بالمتجر حتى لصاحبه
  if (location.pathname === "/" && new URLSearchParams(location.search).has("p")) return <Navigate to={`/store/${me.shop.id}${location.search}`} replace />;
  return (
    <div className="layout">
      <aside className={open ? "open" : ""}>
        <div className="brand"><img src="/mark.png" alt=""/> {me.shop.name}</div>
        <nav>
          {(inShop ? SHOP_NAV : [...NAV, ANALYTICS, ["/store-banner", Shop, "إدارة البانر"] as const, ["/store-accounts", Users, "حسابات الزبائن"] as const]).map(([to, Icon, label]) => (
            <NavLink key={to} to={to} end={to === "/" || to === "/shop"} onClick={() => setOpen(false)}>
              <Icon size={20}/> {label}{to==="/orders"&&pending>0&&<span className="count">{pending}</span>}{to==="/shop/wanted"&&missing>0&&<span className="count">{missing}</span>}
            </NavLink>
          ))}
        </nav>
        <a className="logout" href={"/store/" + me.shop.id} target="_blank" rel="noopener"><ExternalLink size={20}/> افتح المتجر</a>
        <button className="ghost logout" onClick={logout}>تسجيل خروج</button>
      </aside>
      <UndoBar />
      <main>
        {open&&<div className="dismiss" onClick={()=>setOpen(false)}/>}
        <div className="toolbar topbar">
          <button className="menu-btn ghost" onClick={() => setOpen(!open)}><Menu/></button>
          <span className="spacer"/>
          <div className="mode" role="group" aria-label="وين عم تبيع؟">
            <Link to="/" aria-current={!inShop} onClick={()=>enter("online")}><Globe size={17}/> أونلاين{inShop&&pending>0&&<span className="count">{pending}</span>}</Link>
            <Link to="/shop" aria-current={inShop} onClick={()=>enter("shop")}><Shop size={17}/> المحل</Link>
          </div>
          <button aria-label="تغيير المظهر" onClick={()=>{
            localStorage.setItem("theme",dark?"light":"dark");change(!dark)
          }}>{dark?<Sun/>:<Moon/>}</button>
        </div>
        <WaitingPayments />
        <div key={location.pathname} className="page">
        <Suspense fallback={<Skeleton />}><Routes>
          <Route path="/" element={<Admin />} />
          <Route path="/products" element={<Inventory />} />
          <Route path="/orders" element={<Orders />} />
          <Route path="/bot" element={<Bot />} />
          <Route path="/history" element={<Operations side="online" />} />
          <Route path="/shop/wanted" element={<WantedPage />} />
          <Route path="/shop/history" element={<ShopHistory />} />
          <Route path="/reports" element={<OnlineReport />} />
          <Route path="/store-analytics" element={<StoreAnalytics />} />
          <Route path="/store-banner" element={<StoreBanner />} />
          <Route path="/store-accounts" element={<StoreAccounts />} />
          <Route path="/accounts" element={<OnlineAccounts />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/shop" element={<Till />} />
          <Route path="/shop/repairs" element={<Repairs />} />
          <Route path="/shop/invoices" element={<Invoices />} />
          <Route path="/shop/customers" element={<Customers />} />
          <Route path="/shop/suppliers" element={<Suppliers />} />
          <Route path="/shop/purchases" element={<Purchases />} />
          <Route path="/shop/services" element={<Services />} />
          <Route path="/shop/products" element={<Inventory shop />} />
          <Route path="/shop/accounts" element={<Accounts />} />
          <Route path="/shop/reports" element={<Reports />} />
          <Route path="/shop/settings" element={<Settings />} />
          <Route path="/shop/move" element={<Move />} />
          <Route path="/shop/count" element={<Count />} />
          <Route path="*" element={<Navigate to="/" />} />
        </Routes></Suspense></div>
      </main>
    </div>
  );
}
