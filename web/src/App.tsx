import { useState } from "react";
import { Home, ShoppingBag, Store, Wallet, Package, Wrench, Users, Truck, Smartphone, ChartColumn, Bot as Robot, Settings as Gear, Sun, Moon, Menu } from "lucide-react";
import { Skeleton } from "./ui";
import { useLocation, NavLink, Navigate, Route, Routes } from "react-router-dom";
import { api, sessionLogin, setKey } from "./api";
import { useShop } from "./shop";
import Dashboard from "./pages/Dashboard";
import Pos from "./pages/Pos";
import Inventory from "./pages/Inventory";
import Repairs from "./pages/Repairs";
import Suppliers from "./pages/Suppliers";
import Customers from "./pages/Customers";
import Services from "./pages/Services";
import Reports from "./pages/Reports";
import Bot from "./pages/Bot";
import Settings from "./pages/Settings";
import Cash from "./pages/Cash";
import Orders from "./pages/Orders";
import { StoreFront } from "./store/Store";
import { usePendingOrders } from "./orders";

const NAV = [
  ["/", Home, "الرئيسية"], ["/pos", Store, "نقطة البيع"], ["/orders", ShoppingBag, "الطلبات"], ["/repairs", Wrench, "الصيانة"], ["/inventory", Package, "المخزون"],
  ["/customers", Users, "الزبائن والديون"], ["/suppliers", Truck, "الموردين"], ["/cash", Wallet, "الصندوق"], ["/services", Smartphone, "الخدمات"],
  ["/reports", ChartColumn, "التقارير"], ["/bot", Robot, "البوت"], ["/settings", Gear, "الإعدادات"],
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
        <div className="brand"><Smartphone size={40}/> <b>{sessionLogin?"Toplink":"نقطة البيع الذكية"}</b></div>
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
  const [dark,change]=useState(document.documentElement.dataset.theme==="dark");
  if (!loaded) return <Skeleton/>;
  // الزائر بيشوف المتجر على الصفحة الرئيسية، وأي صفحة ثانية بتطلب تسجيل دخول
  if (!me) return location.pathname === "/" ? <StoreFront closed={<Login />} /> : <Login />;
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
        <button className="ghost logout" onClick={logout}>تسجيل خروج</button>
      </aside>
      <main>
        {open&&<div className="dismiss" onClick={()=>setOpen(false)}/>}
        <div className="toolbar topbar">
          <button className="menu-btn ghost" onClick={() => setOpen(!open)}><Menu/></button>
          <span className="spacer"/>
          <button aria-label="تغيير المظهر" onClick={()=>{
            const theme=dark?"light":"dark";
            localStorage.setItem("theme",theme);document.documentElement.dataset.theme=theme;change(!dark)
          }}>{dark?<Sun/>:<Moon/>}</button>
        </div>
        <div key={location.pathname} className="page">
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/pos" element={<Pos />} />
          <Route path="/orders" element={<Orders />} />
          <Route path="/cash" element={<Cash />} />
          <Route path="/inventory" element={<Inventory />} />
          <Route path="/repairs" element={<Repairs />} />
          <Route path="/customers" element={<Customers />} />
          <Route path="/suppliers" element={<Suppliers />} />
          <Route path="/services" element={<Services />} />
          <Route path="/reports" element={<Reports />} />
          <Route path="/bot" element={<Bot />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="*" element={<Navigate to="/" />} />
        </Routes></div>
      </main>
    </div>
  );
}
