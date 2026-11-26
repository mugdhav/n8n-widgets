// Author: Mugdha Vairagade
// Renders the extension's own Pill and Panel inside a Shadow DOM with the extension's
// stylesheet, so the playground shows exactly what the canvas will show.
import type { ComponentChildren } from "preact";
import { createPortal } from "preact/compat";
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import extensionCss from "../../extension/src/ui/styles.css?inline";

export function ShadowView({ children }: { children: ComponentChildren }) {
  const host = useRef<HTMLDivElement>(null);
  const [mount, setMount] = useState<HTMLElement | null>(null);

  useLayoutEffect(() => {
    const el = host.current;
    if (!el) return;
    const root = el.shadowRoot ?? el.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    // Static stacking for the playground; on the canvas App.tsx positions these as fixed.
    style.textContent = `${extensionCss}\n.pg-stack{display:flex;flex-direction:column;align-items:flex-start;gap:12px}`;
    const container = document.createElement("div");
    container.className = "est-root";
    root.replaceChildren(style, container);
    setMount(container);
  }, []);

  return <div ref={host} class="shadow-host">{mount && createPortal(children, mount)}</div>;
}
