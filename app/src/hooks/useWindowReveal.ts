import { useEffect } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";

/**
 * Reveals the initially hidden native window once React has committed the
 * themed first frame. A short timer covers hidden webviews where
 * `requestAnimationFrame` may be throttled until the window is visible; the
 * Rust side also has a page-load fallback in case the frontend fails to boot.
 */
export function useWindowReveal() {
  useEffect(() => {
    if (!isTauri()) return;

    const appWindow = getCurrentWindow();
    let revealed = false;

    const reveal = () => {
      if (revealed) return;
      revealed = true;
      void appWindow.show().catch(() => {});
    };

    const frame = requestAnimationFrame(reveal);
    const fallback = window.setTimeout(reveal, 160);

    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(fallback);
    };
  }, []);
}
