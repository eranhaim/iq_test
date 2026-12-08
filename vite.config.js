import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 8000,
    // Local API (server/). In production the Cloudflare Worker does this.
    proxy: { "/api": "http://localhost:3000" },
  },
});
