import { createORPCClient } from "@orpc/client";
import { TauriLink } from "@sabryio/orpc-tauri/link";
import { contract } from "./contract";
import { RouterContractClient } from "@orpc/contract";

/**
 * Typed Rust <-> TypeScript bridge. The default `TauriLink` invoker calls the
 * Tauri command named after each contract route key through `invoke`.
 */
const link = new TauriLink(contract);

export const client: RouterContractClient<typeof contract> =
  createORPCClient(link);
