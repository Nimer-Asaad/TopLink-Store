import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Routes, Route, BrowserRouter } from "react-router-dom";
import { ShopProvider } from "./shop";
import App from "./App";
import "@fontsource/ibm-plex-sans-arabic/arabic-400.css";
import "@fontsource/ibm-plex-sans-arabic/arabic-700.css";
import "./styles.css";
import "./design.css";
import { Tracking } from "./Public";
import { StorePage } from "./store/Store";
document.documentElement.dataset.theme=localStorage.getItem("theme")||"light";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/track/:token" element={<Tracking/>}/>
        <Route path="/store/:id" element={<StorePage/>}/>
        <Route path="*" element={<ShopProvider><App/></ShopProvider>}/>
      </Routes>
    </BrowserRouter>
  </StrictMode>,
);
