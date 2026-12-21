import { useState } from "react";
import { NavLink, Navigate, Route, Routes } from "react-router-dom";
import { setKey } from "./api";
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

const NAV = [
  ["/", "🏠", "الرئيسية"], ["/pos", "🧾", "الكاشير"], ["/cash", "🗄️", "درج الكاش"], ["/inventory", "📦", "المخزون"], ["/repairs", "🔧", "التصليح"],
  ["/customers", "👥", "الزباين والديون"], ["/suppliers", "🚚", "التجار"], ["/services", "📲", "الخدمات"],
  ["/reports", "📊", "التقارير"], ["/bot", "🤖", "البوت"], ["/settings", "⚙️", "الإعدادات"],
] as const;

function Login() {
  const { refresh } = useShop();
  const [key, setK] = useState("");
  const [err, setErr] = useState("");
  return (
    <div className="login">
      <form className="card" onSubmit={async (e) => {
        e.preventDefault(); setKey(key.trim()); await refresh();
        setErr("المفتاح غلط — جرّب مرة ثانية");
      }}>
        <h2>🏪 نقطة البيع الذكية</h2>
        <p className="muted">ادخل مفتاح المحل (API key) اللي طلعلك لما أنشأت المحل.</p>
        <input autoFocus placeholder="shk_..." value={key} onChange={(e) => setK(e.target.value)} dir="ltr" />
        {err && <div className="error">{err}</div>}
        <button className="primary">دخول</button>
      </form>
    </div>
  );
}

export default function App() {
  const { me, loaded, logout } = useShop();
  const [open, setOpen] = useState(false);
  if (!loaded) return <div className="center muted">…جاري التحميل</div>;
  if (!me) return <Login />;
  return (
    <div className="layout">
      <aside className={open ? "open" : ""}>
        <div className="brand">🏪 {me.shop.name}</div>
        <nav>
          {NAV.map(([to, icon, label]) => (
            <NavLink key={to} to={to} end={to === "/"} onClick={() => setOpen(false)}>
              <span>{icon}</span> {label}
            </NavLink>
          ))}
        </nav>
        <button className="ghost logout" onClick={logout}>تسجيل خروج</button>
      </aside>
      <main>
        <button className="menu-btn ghost" onClick={() => setOpen(!open)}>☰</button>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/pos" element={<Pos />} />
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
        </Routes>
      </main>
    </div>
  );
}
