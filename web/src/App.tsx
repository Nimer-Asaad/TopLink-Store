import { useLayoutEffect, useState } from "react";
import { Home, ShoppingBag, Package, Smartphone, ExternalLink, Bot as Robot, Settings as Gear, Sun, Moon, Menu } from "lucide-react";
import { Skeleton } from "./ui";
import { useLocation, NavLink, Navigate, Route, Routes } from "react-router-dom";
import { api, sessionLogin, setKey } from "./api";
import { useShop } from "./shop";
import Admin from "./pages/Admin";
import Inventory from "./pages/Inventory";
import Bot from "./pages/Bot";
import Settings from "./pages/Settings";
import Orders from "./pages/Orders";
import { StoreFront } from "./store/Store";
import { usePendingOrders } from "./orders";

const NAV = [
  ["/", Home, "الرئيسية"], ["/orders", ShoppingBag, "الطلبات"], ["/bot", Robot, "محادثات البوت"], ["/products", Package, "المنتجات"], ["/settings", Gear, "الإعدادات"],
] as const;

function Login() {
  const { refresh } = useShop();
  const [name,setName] = useState("");
  const [key, setK] = useState("");
  const [err, setErr] = useState("");
  return (
    <div className="login">
      <form className="card" onSubmit={async (e) => {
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
        <div className="brand"><Smartphone size={40}/> <b>TopLink Store</b></div>
        <h2>تسجيل الدخول</h2>
        {sessionLogin ? <input autoFocus required autoComplete="username" placeholder="اسم المستخدم" value={name} onChange={e=>setName(e.target.value)}/> :
          <p className="muted">ادخل مفتاح المحل (API key)</p>}
        <input type="password" required autoFocus={!sessionLogin} autoComplete="current-password" placeholder={sessionLogin?"كلمة المرور":"shk_..."} value={key} onChange={(e) => setK(e.target.value)} />
        {err && <div className="error">{err}</div>}
        <button className="primary">دخول</button>
      </form>
    </div>
  );
}

export default function App() {
  const { me, loaded, logout } = useShop();
  const [open, setOpen] = useState(false);
  const pending=usePendingOrders(!!me);
  const location=useLocation();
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
        <div className="brand"><Smartphone size={33}/> {me.shop.name}</div>
        <nav>
          {NAV.map(([to, Icon, label]) => (
            <NavLink key={to} to={to} end={to === "/"} onClick={() => setOpen(false)}>
              <Icon size={20}/> {label}{to==="/orders"&&pending>0&&<span className="count">{pending}</span>}
            </NavLink>
          ))}
        </nav>
        <a className="logout" href={"/store/" + me.shop.id} target="_blank" rel="noopener"><ExternalLink size={20}/> افتح المتجر</a>
        <button className="ghost logout" onClick={logout}>تسجيل خروج</button>
      </aside>
      <main>
        {open&&<div className="dismiss" onClick={()=>setOpen(false)}/>}
        <div className="toolbar topbar">
          <button className="menu-btn ghost" onClick={() => setOpen(!open)}><Menu/></button>
          <span className="spacer"/>
          <button aria-label="تغيير المظهر" onClick={()=>{
            localStorage.setItem("theme",dark?"light":"dark");change(!dark)
          }}>{dark?<Sun/>:<Moon/>}</button>
        </div>
        <div key={location.pathname} className="page">
        <Routes>
          <Route path="/" element={<Admin />} />
          <Route path="/products" element={<Inventory />} />
          <Route path="/orders" element={<Orders />} />
          <Route path="/bot" element={<Bot />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="*" element={<Navigate to="/" />} />
        </Routes></div>
      </main>
    </div>
  );
}
