import { useEffect } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";

const DOM_READY_EVENT = "superdrugeye:dom-ready";
const DOM_READY_FALLBACK_MS = 250;
const FRAME_FALLBACK_MS = 160;

/**
 * Reveals the initially hidden native window after three signals line up:
 * `DOMContentLoaded` (marked by the inline bootstrap in `index.html`), React's
 * first commit (this effect), and a themed paint frame. `requestAnimationFrame`
 * can be throttled while a window is hidden, so short timers back up both the
 * DOM-ready wait and the frame wait. The Rust side also has a page-load
 * fallback in case the frontend fails to boot.
 */
export function useWindowReveal() {
  useEffect(() => {
    if (!isTauri()) return;

    const appWindow = getCurrentWindow();
    const root = document.documentElement;
    let disposed = false;
    let scheduled = false;
    let revealed = false;
    let frame = 0;
    let domReadyFallback = 0;
    let frameFallback = 0;

    const reveal = () => {
      if (disposed || revealed) return;
      revealed = true;
      void appWindow.show().catch(() => {});
    };

    const scheduleReveal = () => {
      if (disposed || scheduled) return;
      scheduled = true;
      window.clearTimeout(domReadyFallback);
      frame = requestAnimationFrame(reveal);
      frameFallback = window.setTimeout(reveal, FRAME_FALLBACK_MS);
    };

    if (root.dataset.domReady === "true") {
      scheduleReveal();
    } else {
      window.addEventListener(DOM_READY_EVENT, scheduleReveal, { once: true });
      domReadyFallback = window.setTimeout(
        scheduleReveal,
        DOM_READY_FALLBACK_MS,
      );
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      window.clearTimeout(domReadyFallback);
      window.clearTimeout(frameFallback);
      window.removeEventListener(DOM_READY_EVENT, scheduleReveal);
    };
  }, []);
}
