// Author: Mugdha Vairagade
// Content script for n8n Cloud. Silent no-op unless the page is a workflow editor.
// n8n is an SPA, so we watch the URL and mount / unmount as the user navigates.
// The workflow comes from MockWorkflowSource until the live source lands (W3-B).
import { render } from "preact";
import { defineContentScript } from "wxt/utils/define-content-script";
import type { ContentScriptContext } from "wxt/utils/content-script-context";
import {
  createShadowRootUi,
  type ShadowRootContentScriptUi,
} from "wxt/utils/content-script-ui/shadow-root";
import { N8N_CLOUD_MATCH, isEditorUrl } from "../../lib/url";
import { MockWorkflowSource, createEstimator, type Estimator } from "../../estimator";
import { createOverrideStore } from "../../storage";
import { chromeBackend } from "../../storage/chrome";
import { LiveApp } from "../../ui/App";
import { loadBadges, saveBadges } from "../../ui/prefs";
import "../../ui/styles.css";

/** Fallback URL poll interval for SPA navigation. */
const URL_POLL_MS = 500;

/** Minimal Navigation API surface (not in TS's DOM lib yet). */
interface NavigationLike {
  addEventListener(type: "currententrychange", cb: () => void, opts?: AddEventListenerOptions): void;
}

export default defineContentScript({
  matches: [N8N_CLOUD_MATCH],
  cssInjectionMode: "ui",
  main(ctx) {
    watchEditor(ctx);
  },
});

function watchEditor(ctx: ContentScriptContext): void {
  let ui: ShadowRootContentScriptUi<HTMLElement> | undefined;
  let creating: Promise<ShadowRootContentScriptUi<HTMLElement>> | undefined;
  let mounted = false;
  let lastHref = "";
  let estimator: Estimator | undefined;

  async function mountApp(container: HTMLElement): Promise<void> {
    const backend = chromeBackend();
    const store = createOverrideStore(backend);
    const host = location.host;
    const est = createEstimator({ source: new MockWorkflowSource(), store, host });
    estimator = est;
    await store.touchHost(host).catch(() => undefined);
    const badges = await loadBadges(backend.local, host).catch(() => true);
    if (estimator !== est) return;
    render(
      <LiveApp
        estimator={est}
        editOptions={{ sourceUrl: `${location.protocol}//${host}/` }}
        badges={badges}
        onBadgesChange={(on) => {
          saveBadges(backend.local, host, on).catch(() => undefined);
        }}
      />,
      container,
    );
    await est.start();
  }

  async function ensureUi(): Promise<ShadowRootContentScriptUi<HTMLElement>> {
    if (ui) return ui;
    creating ??= createShadowRootUi(ctx, {
      name: "n8n-run-estimator",
      position: "inline",
      anchor: "body",
      append: "last",
      onMount(container) {
        void mountApp(container).catch(() => undefined);
        return container;
      },
      onRemove(container) {
        estimator?.stop();
        estimator = undefined;
        if (container) render(null, container);
      },
    });
    ui = await creating;
    return ui;
  }

  async function sync(): Promise<void> {
    const href = location.href;
    if (href === lastHref) return;
    lastHref = href;
    const want = isEditorUrl(href);
    if (want && !mounted) {
      mounted = true;
      const u = await ensureUi();
      // Navigation may have left the editor while the UI was being created.
      if (mounted && !ctx.isInvalid && !u.mounted) u.mount();
    } else if (!want && mounted) {
      mounted = false;
      ui?.remove();
    }
  }

  // Swallow everything: the widget must never surface errors on n8n pages.
  const tick = () => {
    sync().catch(() => undefined);
  };

  tick();
  ctx.setInterval(tick, URL_POLL_MS);
  const nav = (globalThis as { navigation?: NavigationLike }).navigation;
  try {
    nav?.addEventListener("currententrychange", tick, { signal: ctx.signal });
  } catch {
    // Navigation API unavailable in this context: polling covers it.
  }
  // createShadowRootUi already removes the UI when the context is invalidated.
  ctx.onInvalidated(() => {
    mounted = false;
  });
}
