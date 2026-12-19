import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));
const envDir = fileURLToPath(new URL("../..", import.meta.url));

export default defineConfig(({ mode }) => {
  const { ODDHAVEN_PORT = "8787" } = loadEnv(mode, envDir, "ODDHAVEN_");
  const target = `http://127.0.0.1:${ODDHAVEN_PORT}`;
  return {
    plugins: [react()],
    root,
    envDir,
    server: {
      port: 5173,
      host: "127.0.0.1",
      strictPort: true,
      proxy: { "/ws": { target, ws: true }, "/dev": target },
    },
    build: { outDir: "dist", emptyOutDir: true },
  };
});
