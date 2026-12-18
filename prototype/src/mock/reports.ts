/** Phase 5 lead reports. Read-only, scoped to what the user may see. */
import type { DbState, Lead, LeadSource, LeadStatus, User } from './types';
import { canViewLead, canViewVisit } from './field';
import { LEAD_STATUS_LABEL, SOURCES } from './leadRules';

export const FUNNEL_STAGES: LeadStatus[] = ['NEW', 'CONTACTED', 'QUALIFIED', 'VISIT_SCHEDULED', 'VISIT_DONE', 'NEGOTIATION', 'CONVERTED'];
const STAGE_INDEX = new Map(FUNNEL_STAGES.map((s, i) => [s, i]));

export const RESPONSE_BUCKETS = ['Under 5 min', '5–15 min', '15–60 min', '1–4 hours', 'Over 4 hours', 'Not yet'] as const;

export interface SourceRow {
  source: LeadSource;
  leads: number;
  contacted: number;
  visits: number;
  converted: number;
  conversionRate: number;
  spend: number;
  costPerLead: number | null;
  costPerConversion: number | null;
}

export interface LeaderRow {
  user: User;
  leads: number;
  contactedRate: number;
  visitsDone: number;
  converted: number;
  conversionRate: number;
  medianResponseMin: number | null;
}

export interface LeadReport {
  rangeLabel: string;
  totals: { leads: number; open: number; converted: number; lost: number; conversionRate: number; reEnquiries: number };
  funnel: { status: LeadStatus; label: string; count: number; pctOfTop: number; pctOfPrev: number }[];
  bySource: SourceRow[];
  response: { buckets: { label: string; count: number }[]; medianMin: number | null; withinTargetRate: number };
  leaderboard: LeaderRow[];
  lostReasons: { reason: string; count: number }[];
  visits: { scheduled: number; completed: number; verified: number; noShow: number; cancelled: number; verifiedRate: number };
  spendMonths: string[];
}

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

function monthKey(ms: number) {
  const d = new Date(ms + 5.5 * 3600000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** Months (YYYY-MM, IST) covered by [since, now]. */
export function monthsBetween(since: number, now: number) {
  const out: string[] = [];
  let t = since;
  while (t <= now) {
    const k = monthKey(t);
    if (!out.includes(k)) out.push(k);
    t += 86400000;
  }
  const last = monthKey(now);
  if (!out.includes(last)) out.push(last);
  return out;
}

export function firstResponseMinutes(d: DbState, l: Lead): number | null {
  const ev = d.leadEvents.find((e) => e.leadId === l.id && e.type === 'CONTACT' && typeof e.data.responseMinutes === 'number');
  if (ev) return ev.data.responseMinutes as number;
  if (!l.firstContactedAt) return null;
  return Math.max(0, Math.round((Date.parse(l.firstContactedAt) - Date.parse(l.createdAt)) / 60000));
}

export function buildLeadReport(d: DbState, actor: User, now: number, days: number | null): LeadReport {
  const since = days ? now - days * 86400000 : Math.min(now, ...d.leads.map((l) => Date.parse(l.createdAt)));
  const leads = d.leads.filter((l) => canViewLead(actor, l) && Date.parse(l.createdAt) >= since);
  const ids = new Set(leads.map((l) => l.id));
  const events = d.leadEvents.filter((e) => ids.has(e.leadId));
  const visits = d.siteVisits.filter((v) => ids.has(v.leadId) && canViewVisit(actor, v));

  // furthest stage each lead ever reached
  const reached = new Map<string, number>();
  for (const l of leads) reached.set(l.id, STAGE_INDEX.get(l.status) ?? 0);
  for (const e of events) {
    if (e.type !== 'STATUS') continue;
    const i = STAGE_INDEX.get(e.data.to as LeadStatus);
    if (i !== undefined && i > (reached.get(e.leadId) ?? 0)) reached.set(e.leadId, i);
  }
  const funnelCounts = FUNNEL_STAGES.map((_, i) => leads.filter((l) => (reached.get(l.id) ?? 0) >= i).length);
  const funnel = FUNNEL_STAGES.map((s, i) => ({
    status: s,
    label: i === 0 ? 'Enquiries' : LEAD_STATUS_LABEL[s],
    count: funnelCounts[i],
    pctOfTop: pct(funnelCounts[i], funnelCounts[0]),
    pctOfPrev: i === 0 ? 100 : pct(funnelCounts[i], funnelCounts[i - 1]),
  }));

  const spendMonths = monthsBetween(since, now);
  const bySource: SourceRow[] = SOURCES.map((source) => {
    const ls = leads.filter((l) => l.source === source);
    const converted = ls.filter((l) => l.status === 'CONVERTED').length;
    const spend = actor.role === 'EMPLOYEE' ? 0 : d.campaignSpend.filter((c) => c.source === source && spendMonths.includes(c.month)).reduce((a, c) => a + c.amount, 0);
    return {
      source,
      leads: ls.length,
      contacted: ls.filter((l) => l.firstContactedAt).length,
      visits: visits.filter((v) => v.status === 'COMPLETED' && ls.some((l) => l.id === v.leadId)).length,
      converted,
      conversionRate: pct(converted, ls.length),
      spend,
      costPerLead: spend && ls.length ? Math.round(spend / ls.length) : null,
      costPerConversion: spend && converted ? Math.round(spend / converted) : null,
    };
  }).filter((r) => r.leads || r.spend);

  const responses = leads.map((l) => firstResponseMinutes(d, l));
  const bucketOf = (m: number | null) => (m === null ? 5 : m < 5 ? 0 : m < 15 ? 1 : m < 60 ? 2 : m < 240 ? 3 : 4);
  const buckets = RESPONSE_BUCKETS.map((label) => ({ label, count: 0 }));
  responses.forEach((m) => buckets[bucketOf(m)].count++);
  const answered = responses.filter((m): m is number => m !== null);

  const people = d.users.filter((u) => u.role === 'EMPLOYEE' && (actor.role === 'SUPER_ADMIN' || (actor.role === 'ZONE_ADMIN' && u.zoneId === actor.zoneId)));
  const leaderboard: LeaderRow[] =
    actor.role === 'EMPLOYEE'
      ? []
      : people
          .map((u) => {
            const ls = leads.filter((l) => l.assigneeId === u.id);
            const conv = ls.filter((l) => l.status === 'CONVERTED').length;
            return {
              user: u,
              leads: ls.length,
              contactedRate: pct(ls.filter((l) => l.firstContactedAt).length, ls.length),
              visitsDone: visits.filter((v) => v.employeeId === u.id && v.status === 'COMPLETED').length,
              converted: conv,
              conversionRate: pct(conv, ls.length),
              medianResponseMin: median(ls.map((l) => firstResponseMinutes(d, l)).filter((m): m is number => m !== null)),
            };
          })
          .filter((r) => r.leads)
          .sort((a, b) => b.converted - a.converted || b.conversionRate - a.conversionRate || b.visitsDone - a.visitsDone);

  const lost = new Map<string, number>();
  for (const l of leads) if (l.status === 'LOST') {
    const r = (l.lostReason ?? 'Not given').split(' — ')[0];
    lost.set(r, (lost.get(r) ?? 0) + 1);
  }

  const completed = visits.filter((v) => v.status === 'COMPLETED');
  const verified = completed.filter((v) => v.checkIn?.verified).length;
  const converted = leads.filter((l) => l.status === 'CONVERTED').length;

  return {
    rangeLabel: days ? `Last ${days} days` : 'All time',
    totals: {
      leads: leads.length,
      open: leads.filter((l) => l.status !== 'LOST' && l.status !== 'CONVERTED').length,
      converted,
      lost: leads.filter((l) => l.status === 'LOST').length,
      conversionRate: pct(converted, leads.length),
      reEnquiries: leads.reduce((a, l) => a + l.reEnquiryCount, 0),
    },
    funnel,
    bySource,
    response: { buckets, medianMin: median(answered), withinTargetRate: pct(answered.filter((m) => m < 15).length, leads.length) },
    leaderboard,
    lostReasons: [...lost.entries()].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count),
    visits: {
      scheduled: visits.length,
      completed: completed.length,
      verified,
      noShow: visits.filter((v) => v.status === 'NO_SHOW').length,
      cancelled: visits.filter((v) => v.status === 'CANCELLED').length,
      verifiedRate: pct(verified, completed.length),
    },
    spendMonths,
  };
}
