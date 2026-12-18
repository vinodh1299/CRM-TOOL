/**
 * Lead export: turns the leads a user may see into spreadsheet rows. The
 * backend decides the scope (access follows the current assignment); this file
 * only filters by date / owner / status and shapes the columns.
 */
import type { DbState, Lead, LeadStatus } from './types';
import { LEAD_STATUS_LABEL, PROPERTY_TYPE_LABEL, SOURCE_LABEL, fmtBudget } from './leadRules';

export type ExportStatusFilter = 'all' | 'open' | 'converted' | 'lost';

export interface LeadExportOptions {
  /** IST calendar day, YYYY-MM-DD. Omit both for all time. */
  from?: string;
  to?: string;
  /** A user id, or 'none' for leads with no owner. Omit for everyone in scope. */
  assigneeId?: string;
  status?: ExportStatusFilter;
}

export type Cell = string | number | Date | null;

export interface LeadExportColumn {
  header: string;
  width: number;
  kind?: 'date' | 'datetime' | 'number';
}

export const LEAD_EXPORT_COLUMNS: LeadExportColumn[] = [
  { header: 'Lead code', width: 14 },
  { header: 'Enquiry date', width: 18, kind: 'datetime' },
  { header: 'Name', width: 22 },
  { header: 'Phone', width: 16 },
  { header: 'Email', width: 28 },
  { header: 'Source', width: 16 },
  { header: 'Campaign', width: 22 },
  { header: 'Project', width: 24 },
  { header: 'Property type', width: 14 },
  { header: 'Budget', width: 18 },
  { header: 'Preferred location', width: 20 },
  { header: 'Status', width: 16 },
  { header: 'Score', width: 8, kind: 'number' },
  { header: 'Zone', width: 14 },
  { header: 'Assigned to', width: 18 },
  { header: 'Re-enquiries', width: 12, kind: 'number' },
  { header: 'Last enquiry', width: 18, kind: 'datetime' },
  { header: 'First response', width: 18, kind: 'datetime' },
  { header: 'Last activity', width: 18, kind: 'datetime' },
  { header: 'Next follow-up', width: 18, kind: 'datetime' },
  { header: 'Follow-up note', width: 28 },
  { header: 'Lost reason', width: 22 },
  { header: 'Converted asset', width: 18 },
  { header: 'Converted on', width: 18, kind: 'datetime' },
];

const DAY = 86_400_000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Start of an IST calendar day given as YYYY-MM-DD. */
export function istDay(s: string) {
  return Date.parse(`${s}T00:00:00+05:30`);
}

export function exportRange(opts: LeadExportOptions): { start: number | null; end: number | null; error?: string } {
  const { from, to } = opts;
  if (from && !DATE_RE.test(from)) return { start: null, end: null, error: 'From date is not a valid date.' };
  if (to && !DATE_RE.test(to)) return { start: null, end: null, error: 'To date is not a valid date.' };
  const start = from ? istDay(from) : null;
  const end = to ? istDay(to) + DAY : null; // inclusive of the whole "to" day
  if (start !== null && end !== null && start >= end) return { start, end, error: 'From date must be on or before the To date.' };
  return { start, end };
}

const OPEN = (s: LeadStatus) => s !== 'CONVERTED' && s !== 'LOST';

export function filterForExport<T extends Lead>(leads: T[], opts: LeadExportOptions): T[] {
  const { start, end } = exportRange(opts);
  return leads
    .filter((l) => {
      const t = Date.parse(l.createdAt);
      return (start === null || t >= start) && (end === null || t < end);
    })
    .filter((l) => !opts.assigneeId || (opts.assigneeId === 'none' ? !l.assigneeId : l.assigneeId === opts.assigneeId))
    .filter((l) => {
      switch (opts.status ?? 'all') {
        case 'open':
          return OPEN(l.status);
        case 'converted':
          return l.status === 'CONVERTED';
        case 'lost':
          return l.status === 'LOST';
        default:
          return true;
      }
    })
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

const date = (iso: string | null) => (iso ? new Date(iso) : null);

export function leadExportRow(d: DbState, l: Lead & { score: number }): Cell[] {
  const user = (id: string | null) => d.users.find((u) => u.id === id)?.fullName ?? '';
  const r = l.requirement;
  return [
    l.leadCode,
    date(l.createdAt),
    l.name,
    l.phone,
    l.email,
    SOURCE_LABEL[l.source],
    l.campaign,
    d.projects.find((p) => p.id === l.projectId)?.name ?? '',
    r.propertyType ? PROPERTY_TYPE_LABEL[r.propertyType] : '',
    r.budgetMin || r.budgetMax ? fmtBudget(r.budgetMin, r.budgetMax) : '',
    r.location,
    LEAD_STATUS_LABEL[l.status],
    l.score,
    d.zones.find((z) => z.id === l.zoneId)?.name ?? '',
    l.assigneeId ? user(l.assigneeId) : 'Unassigned',
    l.reEnquiryCount,
    date(l.lastEnquiryAt),
    date(l.firstContactedAt),
    date(l.lastActivityAt),
    date(l.nextFollowUpAt),
    l.nextFollowUpNote,
    l.lostReason ?? '',
    d.assets.find((a) => a.id === l.convertedAssetId)?.assetCode ?? '',
    date(l.convertedAt),
  ];
}
