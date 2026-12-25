import { ORPCError } from "@orpc/client";
import type {
  DrugDetails,
  DrugRecord,
  GnameList,
  ImageInfo,
  RuntimeInfo,
  SearchButton,
  SearchOutput,
} from "../rpc/contract";
import { client } from "../rpc/client";

export type {
  DrugDetails,
  DrugRecord,
  GnameList,
  ImageInfo,
  RuntimeInfo,
  SearchButton,
  SearchOutput,
};

export interface AppErrorInfo {
  code: string;
  title: string;
  message: string;
  detail?: string;
}

const ERROR_TITLES: Record<string, string> = {
  INVALID_INPUT: "Check the input",
  INVALID_URL: "The site address could not be built",
  MISSING_VIEWSTATE: "Unexpected page from SuperDrugEye",
  UPSTREAM: "SuperDrugEye did not respond",
  TIMEOUT: "The request timed out",
  INTERNAL_SERVER_ERROR: "Something went wrong",
  CLIENT_CLOSED_REQUEST: "The request was cancelled",
};

function errorDetail(code: string, data: unknown): string | undefined {
  if (!data || typeof data !== "object") return undefined;
  const values = data as Record<string, unknown>;
  const url = typeof values.url === "string" ? values.url : undefined;

  switch (code) {
    case "UPSTREAM": {
      const attempts =
        typeof values.attempts === "number" ? values.attempts : undefined;
      const parts: string[] = [];
      if (attempts !== undefined) {
        parts.push(
          `Gave up after ${attempts} attempt${attempts === 1 ? "" : "s"}`,
        );
      }
      if (url) parts.push(`Target: ${url}`);
      return parts.length > 0 ? parts.join(" · ") : undefined;
    }
    case "MISSING_VIEWSTATE":
      return url
        ? `The search page at ${url} did not contain the expected ASP.NET form state.`
        : undefined;
    case "INVALID_URL":
      return url ? `Rejected URL: ${url}` : undefined;
    default:
      return undefined;
  }
}

export function toErrorInfo(error: unknown): AppErrorInfo {
  if (error instanceof ORPCError) {
    const code = String(error.code);
    const message = error.message?.trim() || "The operation failed.";
    return {
      code,
      title: ERROR_TITLES[code] ?? "Something went wrong",
      message,
      detail: errorDetail(code, error.data),
    };
  }

  if (error instanceof Error) {
    return {
      code: "INTERNAL_SERVER_ERROR",
      title: ERROR_TITLES.INTERNAL_SERVER_ERROR,
      message: error.message || "The operation failed.",
    };
  }

  return {
    code: "INTERNAL_SERVER_ERROR",
    title: ERROR_TITLES.INTERNAL_SERVER_ERROR,
    message: typeof error === "string" ? error : "The operation failed.",
  };
}

/** Ergonomic wrappers over the typed oRPC client. */
export const api = {
  search(term: string, button: SearchButton): Promise<SearchOutput> {
    return client.search({ input: { term, button } });
  },
  getDetails(name: string): Promise<DrugDetails> {
    return client.get_details({ input: { name } });
  },
  getSimilars(gname: string): Promise<GnameList> {
    return client.get_similars({ input: { gname } });
  },
  getAlternatives(gname: string): Promise<GnameList> {
    return client.get_alternatives({ input: { gname } });
  },
  getImageInfo(gname: string, checkExists: boolean): Promise<ImageInfo> {
    return client.get_image_info({
      input: { gname, check_exists: checkExists },
    });
  },
  runtimeInfo(): Promise<RuntimeInfo> {
    return client.runtime_info(undefined);
  },
};
