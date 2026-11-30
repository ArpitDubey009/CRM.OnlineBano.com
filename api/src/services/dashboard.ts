import { PLATFORMS, type DashboardSummary, type Platform } from '@obcrm/shared';
import { statsRepo } from '../repositories/platform.js';
import { getDb } from '../db.js';

export async function dashboardSummary(tenantId: number, from: string, to: string): Promise<DashboardSummary> {
  const rows = await statsRepo.range(tenantId, from, to);
  const byPlatform = new Map<Platform, { total: number; converted: number }>();
  let total = 0, converted = 0;
  for (const r of rows) {
    const cur = byPlatform.get(r.platform as Platform) ?? { total: 0, converted: 0 };
    cur.total += Number(r.total); cur.converted += Number(r.converted);
    byPlatform.set(r.platform as Platform, cur);
    total += Number(r.total); converted += Number(r.converted);
  }
  // status counts for the range come from leads (indexed) — open vs not_converted split
  const db = getDb();
  const statusRows = await db('leads').where({ tenant_id: tenantId }).whereNull('deleted_at')
    .whereRaw('DATE(created_at) >= ?', [from]).whereRaw('DATE(created_at) <= ?', [to])
    .select('status').count<{ status: string; c: number }[]>('* as c').groupBy('status');
  const statusMap: Record<string, number> = {};
  for (const s of statusRows) statusMap[s.status] = Number(s.c);
  const notConverted = statusMap['not_converted'] ?? 0;
  const open = total - converted - notConverted;
  return {
    totalLeads: total, converted, notConverted, open: Math.max(0, open),
    conversionRate: total > 0 ? Math.round((converted / total) * 1000) / 10 : 0,
    todayNew: await statsRepo.todayNew(tenantId),
    platforms: PLATFORMS.filter((p) => byPlatform.has(p)).map((p) => ({ platform: p, ...byPlatform.get(p)! })),
    range: { from, to },
  };
}

export async function dailySeries(tenantId: number, from: string, to: string) {
  const rows = await statsRepo.range(tenantId, from, to);
  const byDay = new Map<string, { day: string; total: number; converted: number }>();
  for (const r of rows) {
    const day = r.day instanceof Date ? r.day.toISOString().slice(0, 10) : String(r.day).slice(0, 10);
    const cur = byDay.get(day) ?? { day, total: 0, converted: 0 };
    cur.total += Number(r.total); cur.converted += Number(r.converted);
    byDay.set(day, cur);
  }
  return [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day));
}
