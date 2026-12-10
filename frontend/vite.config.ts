import react from "@vitejs/plugin-react";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { defineConfig } from "vitest/config";
import type {Plugin} from "vite";
import {bundledThemes} from "./src/theme/themeCatalog";

// Keep API and WS same-origin on the client. The optional port is for an
// isolated backend in tests; it never changes the host or enters the bundle.
const port = Number(process.env.PI_MOBILE_DEV_BACKEND_PORT ?? 4780);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PI_MOBILE_DEV_BACKEND_PORT must be a valid TCP port");
}
const target = `http://127.0.0.1:${port}`;
function shellWorker():Plugin {
  return {name:"pi-offline-shell",apply:"build",async writeBundle(options,bundle){
    const dir=options.dir;
    if(!dir)throw new Error("Missing output directory");
    const assets=Object.keys(bundle).filter(name=>name.endsWith(".js")||name.endsWith(".css"));
    const files=["/","/manifest.webmanifest","/icon-192.png","/icon-512.png","/icon-maskable-512.png","/apple-touch-icon.png",...assets.map(name=>`/${name}`)];
    const template=await readFile(resolve(dir,"sw.js"),"utf8");
    const hash=createHash("sha256");
    for(const filename of ["index.html",...assets])hash.update(await readFile(resolve(dir,filename)));
    hash.update(template).update(JSON.stringify(bundledThemes));
    const source=template.replace("__PI_BUILD__",hash.digest("hex").slice(0,16)).replace("/* PI_PRECACHE */ []",JSON.stringify(files)).replace("/* PI_THEMES */ []",JSON.stringify(bundledThemes));
    await writeFile(resolve(dir,"sw.js"),source);
  }};
}
export default defineConfig({
  plugins: [react(),shellWorker()],
  server: {
    host: "127.0.0.1",
    strictPort: true,
    proxy: {
      "/api/": { target },
      "^/ws(?:\\?|$)": { target, ws: true },
      "/themes/": { target },
    },
  },
  build: {cssCodeSplit:false,rollupOptions:{output:{
    entryFileNames:"app.js",
    assetFileNames:asset=>asset.names.some(name=>name.endsWith(".css"))?"styles.css":"assets/[name]-[hash][extname]",
    manualChunks:id=>id.includes("/node_modules/zod/")?"protocol":id.includes("/node_modules/")&&/(remark|micromark|react-markdown|mdast|hast|unified)/.test(id)?"markdown":undefined,
  }}},
  test: { environment: "jsdom" },
});
