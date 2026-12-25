import { useEffect, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useQuery } from "@tanstack/react-query";
import { orpc } from "../rpc/orpc";
import { hostOf } from "../lib/format";

function MinimizeGlyph() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d="M3 8h10" />
    </svg>
  );
}

function MaximizeGlyph() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <rect x="3" y="3" width="10" height="10" rx="1.2" />
    </svg>
  );
}

function RestoreGlyph() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <rect x="3" y="5.5" width="7.5" height="7.5" rx="1.2" />
      <path d="M5.5 5.5V4.2C5.5 3.54 6.04 3 6.7 3h4.6c.66 0 1.2.54 1.2 1.2v4.6c0 .66-.54 1.2-1.2 1.2H10" />
    </svg>
  );
}

function CloseGlyph() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d="M3.2 3.2l9.6 9.6M12.8 3.2l-9.6 9.6" />
    </svg>
  );
}

/**
 * Custom Fluent window chrome: draggable brand header, live source status,
 * and native-behaving minimize, maximize/restore, and close controls.
 */
export function TitleBar() {
  const [maximized, setMaximized] = useState(false);
  const { data: runtimeInfo, status } = useQuery(
    orpc.runtime_info.queryOptions(),
  );

  const runtimeHost = runtimeInfo ? hostOf(runtimeInfo.base_url) : null;
  const liveLabel =
    status === "success"
      ? `Live · ${runtimeHost ?? "SuperDrugEye"}`
      : status === "error"
        ? "Source offline"
        : "Connecting…";
  const liveTitle =
    status === "error"
      ? "The source configuration could not be loaded"
      : (runtimeInfo?.base_url ?? "Reading SuperDrugEye source configuration");

  useEffect(() => {
    if (!isTauri()) return;

    const appWindow = getCurrentWindow();
    let disposed = false;
    let unlisten: (() => void) | undefined;

    const syncMaximized = () => {
      void appWindow
        .isMaximized()
        .then((next) => {
          if (!disposed) setMaximized(next);
        })
        .catch(() => {});
    };

    syncMaximized();
    void appWindow
      .onResized(syncMaximized)
      .then((stop) => {
        if (disposed) stop();
        else unlisten = stop;
      })
      .catch(() => {});

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  const handleMinimize = () => {
    if (!isTauri()) return;
    void getCurrentWindow()
      .minimize()
      .catch(() => {});
  };

  const handleToggleMaximize = () => {
    if (!isTauri()) return;
    const appWindow = getCurrentWindow();
    void appWindow
      .toggleMaximize()
      .then(() => appWindow.isMaximized())
      .then((next) => setMaximized(next))
      .catch(() => {});
  };

  const handleClose = () => {
    if (!isTauri()) return;
    void getCurrentWindow()
      .close()
      .catch(() => {});
  };

  return (
    <header
      className="titlebar"
      data-tauri-drag-region="deep"
      aria-label="Window title bar"
    >
      <div className="titlebar-brand">
        <img
          className="titlebar-logo"
          src="/drugeye.svg"
          alt=""
          width={24}
          height={24}
          draggable={false}
        />
        <span className="titlebar-name">SuperDrugEye</span>
        <span className="titlebar-divider" aria-hidden="true" />
        <span className="titlebar-subtitle">Medicine Catalog Explorer</span>
      </div>

      <div
        className={`titlebar-status titlebar-status-${status}`}
        role="status"
        aria-live="polite"
        title={liveTitle}
      >
        <span className="titlebar-status-dot" aria-hidden="true" />
        <span className="titlebar-status-text">{liveLabel}</span>
      </div>

      <div
        className="titlebar-controls"
        role="group"
        aria-label="Window controls"
      >
        <button
          type="button"
          className="window-control window-control-minimize"
          aria-label="Minimize window"
          title="Minimize"
          onClick={handleMinimize}
        >
          <MinimizeGlyph />
        </button>
        <button
          type="button"
          className="window-control window-control-maximize"
          aria-label={maximized ? "Restore window" : "Maximize window"}
          title={maximized ? "Restore" : "Maximize"}
          onClick={handleToggleMaximize}
        >
          {maximized ? <RestoreGlyph /> : <MaximizeGlyph />}
        </button>
        <button
          type="button"
          className="window-control window-control-close"
          aria-label="Close window"
          title="Close"
          onClick={handleClose}
        >
          <CloseGlyph />
        </button>
      </div>
    </header>
  );
}
