// Author: Mugdha Vairagade
import { defineConfig } from "wxt";
import { N8N_CLOUD_MATCH } from "./src/lib/url";

export default defineConfig({
  srcDir: "src",
  publicDir: "public",
  // Explicit imports everywhere: keeps the code greppable and lint/tsc independent of generated globals.
  imports: false,
  manifestVersion: 3,
  targetBrowsers: ["chrome"],
  manifest: {
    name: "Cost & Time Widget for n8n",
    description:
      "Static minimum run time and cost estimate on the n8n canvas. Nothing leaves your browser.",
    permissions: ["storage"],
    host_permissions: [N8N_CLOUD_MATCH],
    optional_host_permissions: ["https://*/*"],
    icons: {
      16: "icon/16.png",
      32: "icon/32.png",
      48: "icon/48.png",
      128: "icon/128.png",
    },
  },
  vite: () => ({
    oxc: { jsx: { runtime: "automatic", importSource: "preact" } },
  }),
});
