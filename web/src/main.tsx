import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Routes, Route, BrowserRouter } from "react-router-dom";
import { ShopProvider } from "./shop";
import App from "./App";
import "@fontsource/ibm-plex-sans-arabic/arabic-400.css";
import "@fontsource/ibm-plex-sans-arabic/arabic-700.css";
import "./styles.css";
import "./design.css";
import "./till/till.css";
import { StorePage } from "./store/Store";
import { CustomerAccount } from "./store/CustomerAccount";
// آخر واحد مشان يغلب اللي قبله عالجوال
import "./mobile.css";
document.documentElement.dataset.theme="light";

if("serviceWorker" in navigator && import.meta.env.PROD)void navigator.serviceWorker.register("/sw.js").catch(()=>{});
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/store/:id" element={<StorePage/>}/>
        <Route path="/store/:id/account" element={<CustomerAccount/>}/>
        <Route path="*" element={<ShopProvider><App/></ShopProvider>}/>
      </Routes>
    </BrowserRouter>
  </StrictMode>,
);
