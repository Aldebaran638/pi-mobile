import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Relative asset paths let the frozen build open from a sandboxed preview document.
export default defineConfig({ base: "./", plugins: [react()] });
