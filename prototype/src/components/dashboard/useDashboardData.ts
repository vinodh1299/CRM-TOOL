import { useMemo } from 'react';
import type { Api, FollowUpItem } from '../../mock/backend';
import { istDayStart } from '../../mock/backend';
import { useDbState } from '../../mock/store';
import { STATUS_LABEL } from '../../mock/rules';
import type { Activity, Asset, AssetStatus, AuditLog } from '../../mock/types';
import { CHART, DAY_MS, RANGES, STATUS_COLOR, STATUS_ORDER, type Range } from './tokens';

export interface SeriesPoint {
  ts: number;
  label: string;
  value: number;
}

export interface KpiDatum {
  id: string;
  label: string;
  value: number;
  /** Text alternative for the sparkline. */
  seriesLabel?: string;
  series?: number[];
  /** Percent change, last half of the series vs first half. */
  trend?: number | null;
  /** Whether a rising trend is good news (true) or bad (false). */
  upIsGood?: boolean;
  tone?: 'default' | 'warn' | 'danger';
  hint?: string;
  href?: string;
}

export interface StatusDatum {
  status: AssetStatus;
  label: string;
  value: number;
  color: string;
}

export interface BarDatum {
  id: string;
  label: string;
  value: number;
  note?: string;
  href?: string;
  flag?: boolean;
}

export interface FeedItem {
  id: string;
  subject: string;
  type: Activity['activityType'];
  assetId: string;
  assetCode: string;
  author: string;
  at: string;
}

export interface TransferItem {
  id: number;
  assetId: string | null;
  assetCode: string;
  from: string;
  to: string;
  by: string;
  at: string;
}

export interface DashboardData {
  role: 'SUPER_ADMIN' | 'ZONE_ADMIN' | 'EMPLOYEE';
  firstName: string;
  scopeLabel: string;
  kpis: KpiDatum[];
  activityByRange: Record<Range, SeriesPoint[]>;
  statuses: StatusDatum[];
  totalAssets: number;
  bars: { title: string; subtitle: string; data: BarDatum[] } | null;
  followUps: { overdue: FollowUpItem[]; today: FollowUpItem[]; upcoming: FollowUpItem[] };
  feed: FeedItem[];
  transfers: TransferItem[];
  zonesWithoutAdmin: { id: string; name: string }[];
  myAssets: Asset[];
}

const dayLabel = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' });

function dailyCounts(timestamps: number[], days: number, today: number): SeriesPoint[] {
  const start = today - (days - 1) * DAY_MS;
  const buckets = Array.from({ length: days }, (_, i) => ({ ts: start + i * DAY_MS, label: dayLabel.format(start + i * DAY_MS), value: 0 }));
  for (const t of timestamps) {
    const idx = Math.floor((t - start) / DAY_MS);
    if (idx >= 0 && idx < days) buckets[idx].value += 1;
  }
  return buckets;
}

function cumulative(timestamps: number[], days: number, today: number): number[] {
  const sorted = [...timestamps].sort((a, b) => a - b);
  return Array.from({ length: days }, (_, i) => {
    const end = today - (days - 1 - i) * DAY_MS + DAY_MS;
    return sorted.filter((t) => t < end).length;
  });
}

/** Percent change of the second half of a series over the first; null when there's no baseline. */
export function halfTrend(series: number[]): number | null {
  const mid = Math.floor(series.length / 2);
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  const before = sum(series.slice(0, mid));
  const after = sum(series.slice(mid));
  if (before === 0) return null;
  return Math.round(((after - before) / before) * 100);
}

function lastValueTrend(series: number[]): number | null {
  const first = series[0];
  const last = series[series.length - 1];
  if (!first) return null;
  return Math.round(((last - first) / first) * 100);
}

/**
 * Derives every dashboard widget from the existing API (dashboard summary,
 * scoped asset/activity lists, follow-ups). Read-only; memoised per commit.
 */
export function useDashboardData(api: Api, refreshKey = 0): { data: DashboardData | null; error: string | null } {
  const db = useDbState();
  return useMemo(() => {
    try {
      const me = api.me();
      const summary = api.dashboard();
      const assets = api.listAssets();
      const activities = assets.flatMap((a) => api.listActivities(a.id)).filter((x) => x.status !== 'CANCELLED');
      const followUps = api.followUps();
      const today = istDayStart(new Date());
      const assetCode = new Map(assets.map((a) => [a.id, a.assetCode]));

      const done = activities.filter((x) => x.status === 'COMPLETED').map((x) => new Date(x.activityAt).getTime());
      const activityByRange = Object.fromEntries(RANGES.map((r) => [r, dailyCounts(done, r, today)])) as Record<Range, SeriesPoint[]>;
      const activitySpark = dailyCounts(done, CHART.sparkDays, today).map((p) => p.value);
      const assetSpark = cumulative(assets.map((a) => new Date(a.createdAt).getTime()), CHART.sparkDays, today);
      const dueSpark = dailyCounts(
        followUps.filter((f) => f.bucket === 'overdue').map((f) => new Date(f.dueAt).getTime()),
        CHART.sparkDays,
        today,
      ).map((p) => p.value);
      const last7 = activitySpark.slice(-7).reduce((a, b) => a + b, 0);

      const activityKpi: KpiDatum = {
        id: 'activities',
        label: 'Activities, last 7 days',
        value: last7,
        series: activitySpark,
        seriesLabel: `Completed activities per day over the last ${CHART.sparkDays} days`,
        trend: halfTrend(activitySpark),
        upIsGood: true,
        href: '/assets',
      };
      const overdueKpi: KpiDatum = {
        id: 'overdue',
        label: 'Overdue follow-ups',
        value: summary.overdue,
        series: dueSpark,
        seriesLabel: 'Overdue follow-ups by original due date',
        tone: summary.overdue ? 'danger' : 'default',
        hint: `${summary.dueToday} due today`,
        href: '/follow-ups',
      };
      const assetKpi = (label: string): KpiDatum => ({
        id: 'assets',
        label,
        value: summary.total,
        series: assetSpark,
        seriesLabel: `Total assets over the last ${CHART.sparkDays} days`,
        trend: lastValueTrend(assetSpark),
        upIsGood: true,
        href: '/assets',
      });

      const statuses: StatusDatum[] = STATUS_ORDER.filter((s) => summary.byStatus[s]).map((s) => ({
        status: s,
        label: STATUS_LABEL[s],
        value: summary.byStatus[s] ?? 0,
        color: STATUS_COLOR[s],
      }));

      const feed: FeedItem[] = summary.recentActivity.map((a) => ({
        id: a.id,
        subject: a.subject,
        type: a.activityType,
        assetId: a.assetId,
        assetCode: assetCode.get(a.assetId) ?? '',
        author: api.userName(a.authorId),
        at: a.createdAt,
      }));

      const base = {
        firstName: me.fullName.split(' ')[0],
        activityByRange,
        statuses,
        totalAssets: summary.total,
        feed,
        followUps: {
          overdue: followUps.filter((f) => f.bucket === 'overdue'),
          today: followUps.filter((f) => f.bucket === 'today'),
          upcoming: followUps.filter((f) => f.bucket === 'upcoming'),
        },
        transfers: [] as TransferItem[],
        zonesWithoutAdmin: [] as { id: string; name: string }[],
        myAssets: [] as Asset[],
      };

      if (summary.role === 'SUPER_ADMIN') {
        const toTransfer = (l: AuditLog): TransferItem => ({
          id: l.id,
          assetId: l.assetId,
          assetCode: (l.assetId && assetCode.get(l.assetId)) || '—',
          from: api.zoneName(String(l.previousValues?.zoneId ?? '')),
          to: api.zoneName(String(l.newValues?.zoneId ?? '')),
          by: api.userName(l.userId),
          at: l.createdAt,
        });
        const data: DashboardData = {
          ...base,
          role: 'SUPER_ADMIN',
          scopeLabel: 'Organisation-wide overview, all zones',
          kpis: [
            assetKpi('Total assets'),
            { id: 'assignments', label: 'Active assignments', value: summary.activeAssignments, hint: `${summary.unassigned} awaiting a zone`, href: '/assets?status=NEW' },
            activityKpi,
            overdueKpi,
          ],
          bars: {
            title: 'Assets by zone',
            subtitle: 'Current zone of every active asset',
            data: summary.zones.map((z) => ({
              id: z.zone.id,
              label: z.zone.name,
              value: z.count,
              note: z.admin ? z.admin.fullName : 'No Zone Admin',
              flag: !z.admin,
              href: `/assets?zoneId=${z.zone.id}`,
            })),
          },
          transfers: summary.recentTransfers.map(toTransfer),
          zonesWithoutAdmin: summary.zonesWithoutAdmin.map((z) => ({ id: z.id, name: z.name })),
        };
        return { data, error: null };
      }

      if (summary.role === 'ZONE_ADMIN') {
        const data: DashboardData = {
          ...base,
          role: 'ZONE_ADMIN',
          scopeLabel: `${api.zoneName(me.zoneId)}: assets, workload and follow-ups`,
          kpis: [
            assetKpi('Zone assets'),
            { id: 'assigned', label: 'Assigned to employees', value: summary.assigned, hint: `${summary.pool} in zone pool`, tone: summary.pool ? 'warn' : 'default', href: '/assets' },
            activityKpi,
            overdueKpi,
          ],
          bars: {
            title: 'Employee workload',
            subtitle: 'Assets currently held by each employee',
            data: summary.employees.map((e) => ({
              id: e.user.id,
              label: e.user.fullName,
              value: e.count,
              note: e.count === 0 ? 'No assets' : e.user.designation,
              flag: e.count === 0,
              href: `/assets?employeeId=${e.user.id}`,
            })),
          },
        };
        return { data, error: null };
      }

      const data: DashboardData = {
        ...base,
        role: 'EMPLOYEE',
        scopeLabel: 'Your assets and follow-ups',
        kpis: [
          assetKpi('My assets'),
          { id: 'today', label: 'Due today', value: summary.dueToday, tone: summary.dueToday ? 'warn' : 'default', hint: `${summary.upcoming} more this week`, href: '/follow-ups' },
          overdueKpi,
          { ...activityKpi, label: 'My activities, last 7 days' },
        ],
        bars: null,
        myAssets: summary.recentlyUpdated,
      };
      return { data, error: null };
    } catch (e) {
      return { data: null, error: e instanceof Error ? e.message : String(e) };
    }
    // db: recompute whenever a transaction commits
  }, [api, db, refreshKey]);
}
