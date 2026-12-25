import React from "react";
import ReactDOM from "react-dom/client";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import "@ui-sdk/core/layer.css";
import "./styles.css";
import App from "./App";
import { queryClient, persister } from "./lib/queryClient";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <PersistQueryClientProvider
      client={queryClient}
      persistOptions={{
        persister,
        // Keep stale entries available so the query-level 24 h check can show
        // them with a stale badge while refetching; caps handle cache size.
        maxAge: Number.POSITIVE_INFINITY,
      }}
    >
      <App />
    </PersistQueryClientProvider>
  </React.StrictMode>,
);
