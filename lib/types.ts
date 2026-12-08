import { z } from "zod";

export const RoleSchema = z.enum(["viewer", "analyst", "admin"]);
export type Role = z.infer<typeof RoleSchema>;

export const ActorContextSchema = z.object({
  userId: z.string().optional(),
  role: RoleSchema.default("viewer"),
  source: z.enum(["manual_ui", "intent_engine", "system"]).default("manual_ui"),
});
export type ActorContext = z.infer<typeof ActorContextSchema>;

export const ProductFilterSchema = z.object({
  search: z.string().optional(),
  category: z.string().optional(),
  status: z.string().optional(),
  tier: z.string().optional(),
  minPrice: z.number().optional(),
  maxPrice: z.number().optional(),
  sortBy: z.enum(["name", "price_asc", "price_desc", "rating", "stock"]).optional(),
});
export type ProductFilter = z.infer<typeof ProductFilterSchema>;

export const CompareProductsSchema = z.object({
  productIds: z.array(z.string()).min(2, "Select at least 2 products to compare").max(5),
});

export const PaymentFilterSchema = z.object({
  status: z.string().optional(),
  method: z.string().optional(),
  gateway: z.string().optional(),
  search: z.string().optional(),
});
export type PaymentFilter = z.infer<typeof PaymentFilterSchema>;

export const ReportTypeSchema = z.enum([
  "revenue_summary",
  "payment_failures",
  "product_performance",
  "order_volume",
]);
export type ReportType = z.infer<typeof ReportTypeSchema>;

export const ReportPresetSchema = z.enum([
  "last_month",
  "this_month",
  "last_30_days",
  "last_90_days",
  "custom",
]);
export type ReportPreset = z.infer<typeof ReportPresetSchema>;

export const GenerateReportSchema = z.object({
  title: z.string().min(2).max(120).optional(),
  type: ReportTypeSchema,
  preset: ReportPresetSchema.default("last_month"),
  dateRangeStart: z.string().optional(),
  dateRangeEnd: z.string().optional(),
  region: z.string().optional(),
  category: z.string().optional(),
});
export type GenerateReportInput = z.infer<typeof GenerateReportSchema>;

export const AuditFilterSchema = z.object({
  userId: z.string().optional(),
  workflowRunId: z.string().optional(),
  source: z.string().optional(),
  status: z.string().optional(),
  actorRole: z.string().optional(),
  search: z.string().optional(),
  limit: z.number().int().min(1).max(500).optional(),
});
export type AuditFilter = z.infer<typeof AuditFilterSchema>;

export interface ProductSpecs {
  throughput?: string;
  latency?: string;
  sla?: string;
  support?: string;
  deployment?: string;
  [key: string]: string | undefined;
}

export interface ProductDTO {
  id: string;
  sku: string;
  name: string;
  category: string;
  price: number;
  rating: number;
  stock: number;
  status: string;
  tier: string;
  warrantyMonths: number;
  description: string;
  specs: ProductSpecs;
  createdAt: string;
}

export interface ServiceResult<T> {
  ok: boolean;
  data?: T;
  error?: string;
  code?: "FORBIDDEN" | "NOT_FOUND" | "VALIDATION_ERROR" | "INTERNAL_ERROR";
}

export const DEMO_USERS: Record<Role, { id: string; name: string; email: string; role: Role; department: string }> = {
  viewer: {
    id: "usr_viewer",
    name: "Maya Lin",
    email: "maya.lin@webintentos.io",
    role: "viewer",
    department: "Operations",
  },
  analyst: {
    id: "usr_analyst",
    name: "Alex Rivera",
    email: "alex.rivera@webintentos.io",
    role: "analyst",
    department: "Finance & BI",
  },
  admin: {
    id: "usr_admin",
    name: "Jordan Vance",
    email: "jordan.vance@webintentos.io",
    role: "admin",
    department: "Platform Engineering",
  },
};
