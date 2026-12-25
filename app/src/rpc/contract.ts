import { oc } from "@orpc/contract";
import { z } from "zod";

/**
 * Shared oRPC contract for the SuperDrugEye Tauri commands.
 *
 * Route keys are the exact snake_case Rust command names registered in
 * `src-tauri/src/lib.rs`. Each procedure takes the standard `{ input }`
 * envelope: Tauri maps that top-level key to the command's `input` parameter.
 */

export const SEARCH_BUTTONS = ["search", "ex", "g", "p", "ph", "help"] as const;

export const searchButtonSchema = z.enum(SEARCH_BUTTONS);
export type SearchButton = z.infer<typeof searchButtonSchema>;

export const drugRecordSchema = z.object({
  name: z.string(),
  price: z.string().optional(),
  price_number: z.number().optional(),
  generic: z.string().optional(),
  category: z.string().optional(),
  manufacturer: z.string().optional(),
  gname: z.string().optional(),
  more_title: z.string().optional(),
  image_hint: z.string().optional(),
  more_url: z.string().optional(),
  similars_url: z.string().optional(),
  alternatives_url: z.string().optional(),
  image_url: z.string().optional(),
  show_image_url: z.string().optional(),
});
export type DrugRecord = z.infer<typeof drugRecordSchema>;

export const drugDetailsSchema = z.object({
  name: z.string().optional(),
  price: z.string().optional(),
  price_number: z.number().optional(),
  description: z.string().optional(),
  category: z.string().optional(),
  source_url: z.string(),
  raw_html_length: z.number().int().nonnegative(),
  is_empty: z.boolean(),
});
export type DrugDetails = z.infer<typeof drugDetailsSchema>;

export const imageInfoSchema = z.object({
  gname: z.string(),
  image_name: z.string(),
  image_url: z.string(),
  show_image_url: z.string(),
  rendered_src: z.string().optional(),
  exists: z.boolean().optional(),
});
export type ImageInfo = z.infer<typeof imageInfoSchema>;

export const searchOutputSchema = z.object({
  term: z.string(),
  button: searchButtonSchema,
  records: z.array(drugRecordSchema),
});
export type SearchOutput = z.infer<typeof searchOutputSchema>;

export const gnameListSchema = z.object({
  gname: z.string(),
  kind: z.enum(["geno", "alto"]),
  records: z.array(drugRecordSchema),
});
export type GnameList = z.infer<typeof gnameListSchema>;

export const runtimeInfoSchema = z.object({
  base_url: z.string(),
  timeout_ms: z.number().int().nonnegative(),
  max_attempts: z.number().int().positive(),
  verify_tls: z.boolean(),
  user_agent: z.string(),
  retry_backoff_ms: z.number().int().nonnegative(),
});
export type RuntimeInfo = z.infer<typeof runtimeInfoSchema>;

/**
 * Declared domain errors mirroring `AppError` in `src-tauri/src/error.rs`.
 * `@sabryio/orpc-tauri` preserves `code` and `data`, so `isDefinedError`
 * narrows these on the client.
 */
export const appErrors = {
  INVALID_INPUT: {},
  INVALID_URL: { data: z.object({ url: z.string() }) },
  MISSING_VIEWSTATE: { data: z.object({ url: z.string() }) },
  UPSTREAM: {
    data: z.object({ url: z.string(), attempts: z.number().int() }),
  },
} as const;

const inputEnvelope = <T extends z.ZodType>(schema: T) =>
  z.object({ input: schema });

export const contract = {
  search: oc
    .input(
      inputEnvelope(z.object({ term: z.string(), button: searchButtonSchema })),
    )
    .output(searchOutputSchema)
    .errors(appErrors),

  get_details: oc
    .input(inputEnvelope(z.object({ name: z.string() })))
    .output(drugDetailsSchema)
    .errors(appErrors),

  get_similars: oc
    .input(inputEnvelope(z.object({ gname: z.string() })))
    .output(gnameListSchema)
    .errors(appErrors),

  get_alternatives: oc
    .input(inputEnvelope(z.object({ gname: z.string() })))
    .output(gnameListSchema)
    .errors(appErrors),

  get_image_info: oc
    .input(
      inputEnvelope(z.object({ gname: z.string(), check_exists: z.boolean() })),
    )
    .output(imageInfoSchema)
    .errors(appErrors),

  runtime_info: oc.input(z.void()).output(runtimeInfoSchema).errors(appErrors),
} as const;

export type Contract = typeof contract;
