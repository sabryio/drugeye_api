import { createRouterUtils } from "@orpc/tanstack-query";
import { client } from "./client";

export const orpc = createRouterUtils(client);
