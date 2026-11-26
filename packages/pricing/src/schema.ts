// Author: Mugdha Vairagade
// Zod schema for the versioned pricing table. Pricing is data, not code.
import { z } from "zod";

/** Upper bound for any single price field, in the table currency. */
export const MAX_PRICE = 10_000;

/** A price: finite, 0 … MAX_PRICE. Rejects negative, NaN, Infinity and absurd values. */
export const priceSchema = z
  .number()
  .refine((n) => Number.isFinite(n), { message: "price must be a finite number" })
  .refine((n) => n >= 0, { message: "price must not be negative" })
  .refine((n) => n <= MAX_PRICE, { message: `price must be at most ${MAX_PRICE}` });

/** YYYY-MM-DD that is also a real calendar date. */
export const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, { message: "expected YYYY-MM-DD" })
  .refine((s) => !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s), {
    message: "not a valid calendar date",
  });

/** `<provider>:<model-or-product>`, e.g. `openai:gpt-4o-mini`, `host:ip-api.com`, `n8n:formTrigger`. */
export const priceKeySchema = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]*:[A-Za-z0-9][A-Za-z0-9._\-/]*$/, {
    message: "key must look like <provider>:<model-or-product>",
  });

export const entrySourceSchema = z.enum(["default", "user", "calibrated", "remote"]);

const common = {
  provider: z.string().min(1),
  label: z.string().min(1),
  source: entrySourceSchema,
  asOf: isoDateSchema,
  /** Official pricing page the value was taken from. */
  sourceUrl: z.url({ protocol: /^https?$/ }),
  notes: z.string().optional(),
};

export const perTokenSchema = z.object({
  ...common,
  rule: z.literal("perToken"),
  inputPerMTok: priceSchema,
  outputPerMTok: priceSchema,
  cachedInputPerMTok: priceSchema.optional(),
});

export const perCallSchema = z.object({ ...common, rule: z.literal("perCall"), pricePerCall: priceSchema });

export const perCharSchema = z.object({ ...common, rule: z.literal("perChar"), pricePerMChar: priceSchema });

export const unitSchema = z.enum(["image", "minute", "second", "email", "message", "request"]);

export const perUnitSchema = z.object({
  ...common,
  rule: z.literal("perUnit"),
  unit: unitSchema,
  pricePerUnit: priceSchema,
});

export const perItemSchema = z.object({ ...common, rule: z.literal("perItem"), pricePerItem: priceSchema });

/** Subscription / free tier: never shown as $0. */
export const planBasedSchema = z.object({ ...common, rule: z.literal("planBased"), note: z.string().min(1) });

/** n8n built-ins with no marginal cost. */
export const freeSchema = z.object({ ...common, rule: z.literal("free"), note: z.string().min(1) });

export const priceEntrySchema = z.discriminatedUnion("rule", [
  perTokenSchema,
  perCallSchema,
  perCharSchema,
  perUnitSchema,
  perItemSchema,
  planBasedSchema,
  freeSchema,
]);

/** n8n Cloud plan, used for the per-execution cost floor (price ÷ included executions). */
export const cloudPlanSchema = z.object({
  label: z.string().min(1),
  /** Currency as published on the plan page (may differ from the table currency). */
  currency: z.string().regex(/^[A-Z]{3}$/),
  pricePerMonth: priceSchema,
  billing: z.enum(["monthly", "annual"]),
  includedExecutions: z.number().int().positive().max(1e9),
  hostedOnCloud: z.boolean(),
  asOf: isoDateSchema,
  sourceUrl: z.url({ protocol: /^https?$/ }),
  notes: z.string().optional(),
});

/** Exchange-rate key: `<FROM>/<TO>`, ISO 4217 codes, e.g. `EUR/USD`. */
export const fxPairSchema = z.string().regex(/^[A-Z]{3}\/[A-Z]{3}$/, { message: "key must look like EUR/USD" });

/** One exchange rate: 1 FROM = `rate` TO, as published on `asOf`. */
export const fxRateSchema = z.object({
  rate: z
    .number()
    .refine((n) => Number.isFinite(n), { message: "rate must be a finite number" })
    .refine((n) => n > 0 && n < 1000, { message: "rate must be greater than 0 and less than 1000" }),
  asOf: isoDateSchema,
  /** Official page the rate was taken from (e.g. the ECB euro reference rates). */
  sourceUrl: z.url({ protocol: /^https?$/ }),
});

export const pricingTableSchema = z.object({
  version: z.number().int().positive(),
  generatedAt: z.string().refine((s) => !Number.isNaN(Date.parse(s)), { message: "generatedAt must be a date" }),
  currency: z.literal("USD"),
  entries: z.record(priceKeySchema, priceEntrySchema),
  cloudPlans: z.record(z.string().regex(/^[a-z0-9-]+$/), cloudPlanSchema).optional(),
  /** Exchange rates to USD for prices published in another currency, keyed `<FROM>/USD`. */
  fxRates: z.record(fxPairSchema, fxRateSchema).optional(),
});

export type PriceKey = z.infer<typeof priceKeySchema>;
export type EntrySource = z.infer<typeof entrySourceSchema>;
export type PriceUnit = z.infer<typeof unitSchema>;
export type PerTokenEntry = z.infer<typeof perTokenSchema>;
export type PerCallEntry = z.infer<typeof perCallSchema>;
export type PerCharEntry = z.infer<typeof perCharSchema>;
export type PerUnitEntry = z.infer<typeof perUnitSchema>;
export type PerItemEntry = z.infer<typeof perItemSchema>;
export type PlanBasedEntry = z.infer<typeof planBasedSchema>;
export type FreeEntry = z.infer<typeof freeSchema>;
export type PriceEntry = z.infer<typeof priceEntrySchema>;
export type PriceRule = PriceEntry["rule"];
export type CloudPlan = z.infer<typeof cloudPlanSchema>;
export type FxRate = z.infer<typeof fxRateSchema>;
/** Keyed `<FROM>/<TO>`, e.g. `EUR/USD`. */
export type FxRates = Record<string, FxRate>;
export type PricingTable = z.infer<typeof pricingTableSchema>;
