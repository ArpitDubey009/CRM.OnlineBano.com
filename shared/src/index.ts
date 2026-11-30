import { z } from 'zod';

// ---------- Enums ----------
export const ROLES = ['superadmin', 'admin', 'employee'] as const;
export type Role = (typeof ROLES)[number];

export const PLATFORMS = [
  'website', 'facebook', 'instagram', 'whatsapp', 'linkedin',
  'indiamart', 'workindia', 'email', 'google_sheet', 'call', 'manual', 'csv',
] as const;
export type Platform = (typeof PLATFORMS)[number];

export const PLATFORM_LABELS: Record<Platform, string> = {
  website: 'Website', facebook: 'Facebook', instagram: 'Instagram', whatsapp: 'WhatsApp',
  linkedin: 'LinkedIn', indiamart: 'IndiaMART', workindia: 'WorkIndia', email: 'Email',
  google_sheet: 'Google Sheet', call: 'Calls', manual: 'Manual', csv: 'CSV Import',
};

export const LEAD_STATUSES = ['new', 'claimed', 'contacted', 'converted', 'not_converted'] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export const LEAD_STATUS_LABELS: Record<LeadStatus, string> = {
  new: 'New', claimed: 'Claimed', contacted: 'Contacted',
  converted: 'Converted', not_converted: 'Not Converted',
};

export const SUBSCRIPTION_PLANS = ['1m', '6m', '1y', 'never'] as const;
export type SubscriptionPlan = (typeof SUBSCRIPTION_PLANS)[number];
export const PLAN_LABELS: Record<SubscriptionPlan, string> = {
  '1m': '1 Month', '6m': '6 Months', '1y': '1 Year', never: 'Never Expires',
};
export const PLAN_DAYS: Record<SubscriptionPlan, number | null> = {
  '1m': 30, '6m': 182, '1y': 365, never: null,
};

export const INTEGRATION_PROVIDERS = [
  'website', 'meta', 'whatsapp', 'indiamart', 'google_sheet', 'email',
] as const;
export type IntegrationProvider = (typeof INTEGRATION_PROVIDERS)[number];

// ---------- Helpers ----------
const phoneSchema = z.string().trim().min(6).max(20).regex(/^[+0-9 ()-]+$/, 'Invalid phone number');
const emailSchema = z.string().trim().toLowerCase().email().max(190);

/** Normalize phone to E.164 with India (+91) default. Returns null if unparseable. */
export function normalizePhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let d = raw.replace(/[^\d+]/g, '');
  if (d.startsWith('+')) d = d.slice(1);
  else if (d.startsWith('00')) d = d.slice(2);
  d = d.replace(/\D/g, '');
  if (d.length === 10) return '+91' + d;
  if (d.length === 11 && d.startsWith('0')) return '+91' + d.slice(1);
  if (d.length === 12 && d.startsWith('91')) return '+' + d;
  if (d.length === 13 && d.startsWith('091')) return '+' + d.slice(1);
  if (d.length >= 11 && d.length <= 15) return '+' + d;
  return null;
}

export function normalizeEmail(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const e = raw.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : null;
}

// ---------- Auth ----------
export const loginSchema = z.object({
  username: z.string().trim().min(3).max(60),
  password: z.string().min(8).max(128),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const forgotPasswordSchema = z.object({ username: z.string().trim().min(3).max(60) });
export const resetPasswordSchema = z.object({
  token: z.string().min(20).max(200),
  password: z.string().min(8).max(128).regex(/[A-Za-z]/, 'Must contain a letter').regex(/[0-9]/, 'Must contain a number'),
});

export interface MeResponse {
  id: string; username: string; name: string; role: Role;
  tenantId: string | null; tenantName: string | null;
  theme: 'light' | 'dark';
  subscription: { plan: SubscriptionPlan; expiresAt: string | null; daysLeft: number | null; expired: boolean } | null;
}

// ---------- Tenants / employees ----------
export const createTenantSchema = z.object({
  name: z.string().trim().min(2).max(120),
  username: z.string().trim().min(3).max(60).regex(/^[a-zA-Z0-9._-]+$/, 'Letters, numbers, . _ - only'),
  password: z.string().min(8).max(128).regex(/[A-Za-z]/).regex(/[0-9]/),
  confirmPassword: z.string(),
  plan: z.enum(SUBSCRIPTION_PLANS),
  adminName: z.string().trim().min(2).max(120),
}).refine((d) => d.password === d.confirmPassword, { message: 'Passwords do not match', path: ['confirmPassword'] });
export type CreateTenantInput = z.infer<typeof createTenantSchema>;

export const updateTenantSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  adminName: z.string().trim().min(2).max(120).optional(),
});

export const extendSubscriptionSchema = z.object({ plan: z.enum(SUBSCRIPTION_PLANS) });

export const createEmployeeSchema = z.object({
  name: z.string().trim().min(2).max(120),
  username: z.string().trim().min(3).max(60).regex(/^[a-zA-Z0-9._-]+$/),
  password: z.string().min(8).max(128).regex(/[A-Za-z]/).regex(/[0-9]/),
  confirmPassword: z.string(),
}).refine((d) => d.password === d.confirmPassword, { message: 'Passwords do not match', path: ['confirmPassword'] });
export type CreateEmployeeInput = z.infer<typeof createEmployeeSchema>;

export const updateEmployeeSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  status: z.enum(['active', 'disabled']).optional(),
});

export const resetEmployeePasswordSchema = z.object({
  password: z.string().min(8).max(128).regex(/[A-Za-z]/).regex(/[0-9]/),
});

// ---------- Leads ----------
export const quickAddLeadSchema = z.object({
  platform: z.enum(PLATFORMS),
  name: z.string().trim().min(2).max(160),
  phone: phoneSchema.optional().or(z.literal('')),
  email: emailSchema.optional().or(z.literal('')),
  message: z.string().trim().max(4000).optional().or(z.literal('')),
}).refine((d) => (d.phone && d.phone.length > 0) || (d.email && d.email.length > 0), {
  message: 'Phone or email is required', path: ['phone'],
});
export type QuickAddLeadInput = z.infer<typeof quickAddLeadSchema>;

export const remarkSchema = z.object({ body: z.string().trim().min(1).max(4000) });
export const leadStatusSchema = z.object({ status: z.enum(['contacted', 'converted', 'not_converted']) });
export const reassignSchema = z.object({ ownerId: z.string().min(10).max(40).nullable() });

export interface LeadDTO {
  id: string; platform: Platform; name: string; phone: string | null; email: string | null;
  message: string | null; status: LeadStatus; ownerId: string | null; ownerName: string | null;
  claimedAt: string | null; createdAt: string; updatedAt: string;
  duplicateCount?: number;
}
export interface LeadDetailDTO extends LeadDTO {
  remarks: { id: string; authorId: string; authorName: string; body: string; createdAt: string }[];
  activity: { id: string; actorName: string | null; action: string; meta: Record<string, unknown> | null; createdAt: string }[];
  duplicateHits: { id: string; source: string; matchType: string; createdAt: string }[];
}
export interface LeadListResponse {
  items: LeadDTO[]; nextCursor: string | null; total: number;
  counts: Record<string, number>;
}

// ---------- Dashboard ----------
export interface DashboardSummary {
  totalLeads: number; converted: number; notConverted: number; open: number;
  conversionRate: number; todayNew: number;
  platforms: { platform: Platform; total: number; converted: number }[];
  range: { from: string; to: string };
}

// ---------- Integrations ----------
export const connectIntegrationSchema = z.object({
  provider: z.enum(INTEGRATION_PROVIDERS),
  consent: z.literal(true, { errorMap: () => ({ message: 'Consent is required' }) }),
  authorizedBy: z.string().trim().min(2).max(120),
  config: z.record(z.string(), z.string()).default({}),
});
export type ConnectIntegrationInput = z.infer<typeof connectIntegrationSchema>;

export interface IntegrationDTO {
  id: string; provider: IntegrationProvider; status: 'connected' | 'disconnected' | 'error';
  lastSyncAt: string | null; lastError: string | null; authorizedBy: string | null;
  connectedAt: string | null; config: Record<string, string>;
}

// ---------- CSV ----------
export const csvPreviewSchema = z.object({
  csv: z.string().min(1).max(8_000_000),
  platform: z.enum(PLATFORMS),
  mapping: z.object({
    name: z.string().min(1), phone: z.string().optional(), email: z.string().optional(), message: z.string().optional(),
  }),
});
export const csvCommitSchema = csvPreviewSchema.extend({ previewToken: z.string().min(10) });

// ---------- Affiliate ----------
export const affiliateSchema = z.object({
  contactName: z.string().trim().min(2).max(120),
  email: emailSchema,
  phone: phoneSchema,
  company: z.string().trim().max(160).optional().or(z.literal('')),
  notes: z.string().trim().max(2000).optional().or(z.literal('')),
});
export type AffiliateInput = z.infer<typeof affiliateSchema>;

// ---------- Notifications / presence ----------
export interface NotificationDTO {
  id: string; kind: string; title: string; body: string | null;
  payload: Record<string, unknown> | null; readAt: string | null; createdAt: string;
}
export interface PresenceDTO { userId: string; name: string; username: string; role: Role; online: boolean; lastSeenAt: string | null }

// ---------- Public capture ----------
export const captureSchema = z.object({
  name: z.string().trim().min(2).max(160),
  phone: phoneSchema.optional().or(z.literal('')),
  email: emailSchema.optional().or(z.literal('')),
  message: z.string().trim().max(4000).optional().or(z.literal('')),
  website_hp: z.string().max(200).optional(), // honeypot: humans leave it empty; bots get silently accepted
  idempotencyKey: z.string().max(120).optional(),
}).refine((d) => (d.phone && d.phone.length > 0) || (d.email && d.email.length > 0), {
  message: 'Phone or email is required', path: ['phone'],
});

// ---------- API error envelope ----------
export interface ApiError { error: { code: string; message: string; requestId?: string; fields?: Record<string, string> } }

export const THEME_KEY = 'obcrm-theme';
