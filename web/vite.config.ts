import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// بالتطوير: الواجهة على 5173 وطلبات /api بتروح لسيرفر Node (3000)
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { "/api": "http://localhost:3000" } },
});
