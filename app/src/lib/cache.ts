import { createDiskCache } from "../hooks/useDiskCache";
import {
  CACHE_MAX_DETAILS,
  CACHE_MAX_GNAME,
  CACHE_MAX_SEARCH,
} from "./constants";

export const searchCache = createDiskCache(
  "drugeye-cache-search.json",
  "drugeye.cache.search",
  CACHE_MAX_SEARCH,
);

export const detailsCache = createDiskCache(
  "drugeye-cache-details.json",
  "drugeye.cache.details",
  CACHE_MAX_DETAILS,
);

export const gnameCache = createDiskCache(
  "drugeye-cache-gname.json",
  "drugeye.cache.gname",
  CACHE_MAX_GNAME,
);
