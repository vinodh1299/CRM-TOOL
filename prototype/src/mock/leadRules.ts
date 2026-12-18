/** Lead business rules: statuses, response targets, scoring, templates. */
import type { ContactChannel, ContactOutcome, Lead, LeadEvent, LeadSource, LeadStatus, PropertyType } from './types';

export const LEAD_STATUS_LABEL: Record<LeadStatus, string> = {
  NEW: 'New',
  CONTACTED: 'Contacted',
  QUALIFIED: 'Qualified',
  VISIT_SCHEDULED: 'Visit scheduled',
  VISIT_DONE: 'Visit done',
  NEGOTIATION: 'Negotiation',
  CONVERTED: 'Converted',
  LOST: 'Lost',
};

/** Board columns, in pipeline order. */
export const LEAD_BOARD_COLUMNS: LeadStatus[] = ['NEW', 'CONTACTED', 'QUALIFIED', 'VISIT_SCHEDULED', 'VISIT_DONE', 'NEGOTIATION', 'CONVERTED', 'LOST'];

export const LEAD_TRANSITIONS: Record<LeadStatus, LeadStatus[]> = {
  NEW: ['CONTACTED', 'LOST'],
  CONTACTED: ['QUALIFIED', 'LOST'],
  QUALIFIED: ['VISIT_SCHEDULED', 'NEGOTIATION', 'LOST'],
  VISIT_SCHEDULED: ['VISIT_DONE', 'QUALIFIED', 'LOST'],
  VISIT_DONE: ['NEGOTIATION', 'VISIT_SCHEDULED', 'LOST'],
  NEGOTIATION: ['LOST'],
  CONVERTED: [],
  LOST: ['NEW'],
};

export function leadTransitionNeedsReason(from: LeadStatus, to: LeadStatus) {
  return to === 'LOST' || from === 'LOST';
}

export const LOST_REASONS = ['Budget mismatch', 'Location not suitable', 'Bought elsewhere', 'Not reachable', 'Not interested', 'Junk / wrong number'];

export const SOURCE_LABEL: Record<LeadSource, string> = {
  PORTAL_99ACRES: '99acres',
  PORTAL_MAGICBRICKS: 'MagicBricks',
  PORTAL_HOUSING: 'Housing.com',
  WEBSITE: 'Website form',
  FACEBOOK_ADS: 'Facebook ads',
  GOOGLE_ADS: 'Google ads',
  WALK_IN: 'Walk-in',
  REFERRAL: 'Referral',
  CHANNEL_PARTNER: 'Channel partner',
};

export const SOURCES = Object.keys(SOURCE_LABEL) as LeadSource[];

export const PROPERTY_TYPE_LABEL: Record<PropertyType, string> = {
  APARTMENT: 'Apartment',
  VILLA: 'Villa',
  PLOT: 'Plot',
  COMMERCIAL: 'Commercial',
};

export const CHANNEL_LABEL: Record<ContactChannel, string> = { CALL: 'Call', WHATSAPP: 'WhatsApp', EMAIL: 'Email' };

export const OUTCOME_LABEL: Record<ContactOutcome, string> = {
  CONNECTED: 'Connected',
  NO_ANSWER: 'No answer',
  CALL_BACK: 'Asked to call back',
  NOT_INTERESTED: 'Not interested',
  SENT: 'Message sent',
};

/** Outcomes that count as having reached the person (moves NEW → CONTACTED). */
export const REACHED_OUTCOMES: ContactOutcome[] = ['CONNECTED', 'CALL_BACK', 'NOT_INTERESTED', 'SENT'];

// ---------- first-response target (system settings in the real app) ----------
export const RESPOND_WITHIN_MIN = 15;
export const ESCALATE_AFTER_MIN = 60;

export type SlaState = 'met' | 'pending' | 'breached' | 'escalated' | 'n/a';

export function slaState(lead: Lead, now: number): SlaState {
  if (lead.status === 'LOST' || lead.status === 'CONVERTED') return 'n/a';
  if (lead.firstContactedAt) return 'met';
  const ageMin = (now - new Date(lead.lastEnquiryAt).getTime()) / 60000;
  if (ageMin >= ESCALATE_AFTER_MIN) return 'escalated';
  if (ageMin >= RESPOND_WITHIN_MIN) return 'breached';
  return 'pending';
}

// ---------- lead score ----------
export const SOURCE_POINTS: Record<LeadSource, number> = {
  REFERRAL: 25,
  WALK_IN: 25,
  WEBSITE: 20,
  CHANNEL_PARTNER: 20,
  GOOGLE_ADS: 15,
  PORTAL_99ACRES: 12,
  PORTAL_MAGICBRICKS: 12,
  PORTAL_HOUSING: 12,
  FACEBOOK_ADS: 8,
};

const STAGE_POINTS: Partial<Record<LeadStatus, number>> = {
  QUALIFIED: 10,
  VISIT_SCHEDULED: 15,
  VISIT_DONE: 25,
  NEGOTIATION: 35,
};

export const SCORE_BANDS = { hot: 60, warm: 35 } as const;
export type ScoreBand = 'hot' | 'warm' | 'cold';

export interface ScoreLine {
  label: string;
  points: number;
}

/** Simple, explainable points model. Returns the total and each line. */
export function scoreLead(lead: Lead, events: LeadEvent[], now: number): { score: number; band: ScoreBand; lines: ScoreLine[] } {
  if (lead.status === 'LOST') return { score: 0, band: 'cold', lines: [{ label: 'Lead is lost', points: 0 }] };
  if (lead.status === 'CONVERTED') return { score: 100, band: 'hot', lines: [{ label: 'Converted', points: 100 }] };
  const lines: ScoreLine[] = [{ label: `Source: ${SOURCE_LABEL[lead.source]}`, points: SOURCE_POINTS[lead.source] }];
  if (lead.requirement.budgetMax || lead.requirement.budgetMin) lines.push({ label: 'Budget given', points: 10 });
  if (lead.projectId) lines.push({ label: 'Asked about a specific project', points: 10 });
  if (lead.email) lines.push({ label: 'Email given', points: 5 });
  if (events.some((e) => e.type === 'CONTACT' && e.data.outcome === 'CONNECTED')) lines.push({ label: 'Spoke with us', points: 15 });
  const stage = STAGE_POINTS[lead.status];
  if (stage) lines.push({ label: `Stage: ${LEAD_STATUS_LABEL[lead.status]}`, points: stage });
  if (events.some((e) => e.type === 'VISIT_COMPLETED' && e.data.verified)) lines.push({ label: 'Site visit verified by location', points: 5 });
  if (events.some((e) => e.type === 'VISIT_COMPLETED' && e.data.outcome === 'INTERESTED')) lines.push({ label: 'Interested after visit', points: 10 });
  if (lead.reEnquiryCount) lines.push({ label: `Enquired again ×${lead.reEnquiryCount}`, points: Math.min(15, lead.reEnquiryCount * 5) });
  if (events.some((e) => e.type === 'CONTACT' && e.data.outcome === 'NOT_INTERESTED')) lines.push({ label: 'Said not interested', points: -20 });
  const idleDays = Math.floor((now - new Date(lead.lastActivityAt).getTime()) / 86400000);
  if (idleDays > 3) lines.push({ label: `No activity for ${idleDays} days`, points: -Math.min(30, idleDays - 3) });
  const score = Math.max(0, Math.min(100, lines.reduce((a, l) => a + l.points, 0)));
  const band: ScoreBand = score >= SCORE_BANDS.hot ? 'hot' : score >= SCORE_BANDS.warm ? 'warm' : 'cold';
  return { score, band, lines };
}

// ---------- WhatsApp templates ----------
export interface MessageTemplate {
  id: string;
  name: string;
  body: string;
}

export const WHATSAPP_TEMPLATES: MessageTemplate[] = [
  {
    id: 'intro',
    name: 'Introduction',
    body: 'Hello {{name}}, this is {{agent}}. Thank you for your interest in {{project}}. When is a good time to talk about your requirement?',
  },
  {
    id: 'visit',
    name: 'Site visit confirmation',
    body: 'Hi {{name}}, confirming your site visit to {{project}} ({{location}}). I will meet you there. Please call me on arrival. — {{agent}}',
  },
  {
    id: 'brochure',
    name: 'Brochure share',
    body: 'Hi {{name}}, as discussed, I am sharing the brochure and price list for {{project}}. Let me know if you have any questions. — {{agent}}',
  },
  {
    id: 'followup',
    name: 'Gentle follow-up',
    body: 'Hello {{name}}, just checking in on your search for a property in {{location}}. Would you like to see a few options this week? — {{agent}}',
  },
];

export function renderTemplate(body: string, vars: Record<string, string>) {
  return body.replace(/\{\{(\w+)\}\}/g, (_, k: string) => vars[k] || '');
}

// ---------- budget formatting ----------
export function fmtINR(n: number | null | undefined) {
  if (!n) return '—';
  if (n >= 1e7) return `₹${(n / 1e7).toFixed(n % 1e7 ? 2 : 0)} Cr`;
  if (n >= 1e5) return `₹${(n / 1e5).toFixed(n % 1e5 ? 1 : 0)} L`;
  return `₹${n.toLocaleString('en-IN')}`;
}

export function fmtBudget(min: number | null, max: number | null) {
  if (!min && !max) return 'Not given';
  if (min && max) return `${fmtINR(min)} – ${fmtINR(max)}`;
  return max ? `Up to ${fmtINR(max)}` : `From ${fmtINR(min)}`;
}

export function normalisePhone(p: string) {
  const digits = p.replace(/\D/g, '');
  return digits.slice(-10);
}
