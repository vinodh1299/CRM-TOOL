/**
 * Lead module (Phases 1-3 of docs/lead-management-plan.md): capture, duplicate
 * detection, rule-based routing, pipeline, contact logging, follow-ups and
 * scoring. Uses the same guards, transactions and audit log as assets, and the
 * same rule: access follows the current assignment.
 */
import type {
  AssignmentRule,
  ContactChannel,
  ContactOutcome,
  DbState,
  Lead,
  LeadEvent,
  LeadEventType,
  LeadRequirement,
  LeadSource,
  LeadStatus,
  Project,
  RuleAction,
  RuleConditions,
  User,
} from './types';
import { badRequest, blocked, conflict, forbidden, notFound } from './errors';
import {
  LEAD_TRANSITIONS,
  REACHED_OUTCOMES,
  SOURCES,
  leadTransitionNeedsReason,
  normalisePhone,
  scoreLead,
  slaState,
  type ScoreBand,
  type ScoreLine,
  type SlaState,
} from './leadRules';
import { istDayStart } from './time';
import { assertClockedIn } from './field';
import { LEAD_EXPORT_COLUMNS, exportRange, filterForExport, leadExportRow, type LeadExportOptions } from './leadExport';

export interface LeadCtx {
  getState(): DbState;
  tx<T>(fn: (d: DbState, rid: string) => T): T;
  audit(
    d: DbState,
    rid: string,
    actor: User | null,
    action: string,
    entityType: string,
    entityId: string,
    assetId: string | null,
    prev: Record<string, unknown> | null,
    next: Record<string, unknown> | null,
  ): void;
  nextId(d: DbState, prefix: string): string;
  requireActor(d: DbState, userId: string): User;
  now(): Date;
}

export interface LeadInput {
  name: string;
  phone: string;
  email?: string;
  source: LeadSource;
  campaign?: string;
  projectId?: string | null;
  requirement?: Partial<LeadRequirement>;
  note?: string;
}

export interface LeadView extends Lead {
  score: number;
  band: ScoreBand;
  sla: SlaState;
}

export interface RoutingResult {
  ruleId: string | null;
  ruleName: string | null;
  zoneId: string | null;
  assigneeId: string | null;
  explanation: string;
}

export interface LeadFollowUp {
  lead: LeadView;
  dueAt: string;
  note: string;
  bucket: 'overdue' | 'today' | 'upcoming' | 'later';
}

export interface RuleInput {
  id?: string;
  name: string;
  active: boolean;
  conditions: RuleConditions;
  action: RuleAction;
}

export type LeadBucket = 'all' | 'unassigned' | 're_enquired' | 'escalated' | 'hot' | 'follow_up';

const OPEN = (s: LeadStatus) => s !== 'LOST' && s !== 'CONVERTED';

export function openLeadsOf(d: DbState, userId: string) {
  return d.leads.filter((l) => l.assigneeId === userId && OPEN(l.status));
}

/** DB-style checks for leads, run with the other constraints at commit. */
export function checkLeadConstraints(d: DbState): string[] {
  const errors: string[] = [];
  for (const l of d.leads) {
    if (!l.assigneeId || !OPEN(l.status)) continue;
    const u = d.users.find((x) => x.id === l.assigneeId);
    if (!u || u.role !== 'EMPLOYEE' || u.zoneId !== l.zoneId) errors.push(`lead assignee/zone mismatch on ${l.leadCode}`);
  }
  const codes = new Set<string>();
  for (const l of d.leads) {
    if (codes.has(l.leadCode)) errors.push(`duplicate lead code ${l.leadCode}`);
    codes.add(l.leadCode);
  }
  return errors;
}

function eligibleEmployees(d: DbState, zoneId: string) {
  return d.users.filter((u) => u.role === 'EMPLOYEE' && u.status === 'ACTIVE' && u.zoneId === zoneId);
}

function leadBudget(req: Partial<LeadRequirement> | undefined) {
  return req?.budgetMax ?? req?.budgetMin ?? null;
}

export function ruleMatches(c: RuleConditions, input: Pick<LeadInput, 'source' | 'projectId' | 'requirement'>) {
  if (c.sources?.length && !c.sources.includes(input.source)) return false;
  if (c.projectIds?.length && (!input.projectId || !c.projectIds.includes(input.projectId))) return false;
  const b = leadBudget(input.requirement);
  if (c.budgetMin && (!b || b < c.budgetMin)) return false;
  if (c.budgetMax && (!b || b > c.budgetMax)) return false;
  return true;
}

/**
 * Applies the first matching active rule. With commit=false it only peeks
 * (used by "Test rule"), so counters don't move.
 */
export function routeLead(d: DbState, input: Pick<LeadInput, 'source' | 'projectId' | 'requirement'>, commit: boolean): RoutingResult {
  const rules = d.assignmentRules.filter((r) => r.active).sort((a, b) => a.order - b.order);
  const name = (id: string | null) => d.users.find((u) => u.id === id)?.fullName ?? '';
  const zoneName = (id: string) => d.zones.find((z) => z.id === id)?.name ?? '';
  for (const r of rules) {
    if (!ruleMatches(r.conditions, input)) continue;
    const a = r.action;
    const pool = (why: string): RoutingResult => ({ ruleId: r.id, ruleName: r.name, zoneId: a.zoneId, assigneeId: null, explanation: `${r.name}: ${why} → ${zoneName(a.zoneId)} pool` });
    const eligible = eligibleEmployees(d, a.zoneId);
    if (a.type === 'ZONE_POOL') return pool('send to zone pool');
    if (a.type === 'USER') {
      if (!eligible.some((u) => u.id === a.employeeId)) return pool(`${name(a.employeeId) || 'employee'} unavailable`);
      return { ruleId: r.id, ruleName: r.name, zoneId: a.zoneId, assigneeId: a.employeeId, explanation: `${r.name}: always ${name(a.employeeId)}` };
    }
    if (a.type === 'ROUND_ROBIN') {
      const ids = a.employeeIds.length ? a.employeeIds : eligible.map((u) => u.id);
      const candidates = ids.filter((id) => eligible.some((u) => u.id === id));
      if (!candidates.length) return pool('no active employees');
      const key = `${r.id}:rr`;
      const cursor = d.ruleCounters[key] ?? 0;
      const pick = candidates[cursor % candidates.length];
      if (commit) d.ruleCounters[key] = cursor + 1;
      return { ruleId: r.id, ruleName: r.name, zoneId: a.zoneId, assigneeId: pick, explanation: `${r.name}: round robin, next is ${name(pick)}` };
    }
    // PERCENT: weighted fair share; picks whoever is furthest below their target.
    const split = a.split.filter((s) => s.percent > 0 && eligible.some((u) => u.id === s.employeeId));
    if (!split.length) return pool('no active employees in the split');
    const weight = split.reduce((x, s) => x + s.percent, 0);
    const count = (id: string) => d.ruleCounters[`${r.id}:${id}`] ?? 0;
    const total = split.reduce((x, s) => x + count(s.employeeId), 0);
    let best = split[0];
    let bestGap = -Infinity;
    for (const s of split) {
      const gap = (s.percent / weight) * (total + 1) - count(s.employeeId);
      if (gap > bestGap + 1e-9) {
        best = s;
        bestGap = gap;
      }
    }
    if (commit) d.ruleCounters[`${r.id}:${best.employeeId}`] = count(best.employeeId) + 1;
    return { ruleId: r.id, ruleName: r.name, zoneId: a.zoneId, assigneeId: best.employeeId, explanation: `${r.name}: ${best.percent}% share, next is ${name(best.employeeId)}` };
  }
  return { ruleId: null, ruleName: null, zoneId: null, assigneeId: null, explanation: 'No active rule matched → Super Admin inbox' };
}

export function createLeadModule(ctx: LeadCtx) {
  const iso = () => ctx.now().toISOString();

  function event(d: DbState, leadId: string, type: LeadEventType, actor: User | null, data: Record<string, unknown> = {}) {
    const e: LeadEvent = { id: ctx.nextId(d, 'lev'), leadId, type, authorId: actor?.id ?? null, at: iso(), data };
    d.leadEvents.push(e);
    return e;
  }

  function view(d: DbState, l: Lead): LeadView {
    const now = ctx.now().getTime();
    const { score, band } = scoreLead(l, d.leadEvents.filter((e) => e.leadId === l.id), now);
    return { ...l, score, band, sla: slaState(l, now) };
  }

  function canView(actor: User, l: Lead) {
    if (actor.role === 'SUPER_ADMIN') return true;
    if (actor.role === 'ZONE_ADMIN') return l.zoneId !== null && l.zoneId === actor.zoneId;
    return l.assigneeId === actor.id;
  }

  function scoped(d: DbState, actor: User) {
    return d.leads.filter((l) => canView(actor, l));
  }

  function visible(d: DbState, actor: User, id: string) {
    const l = d.leads.find((x) => x.id === id);
    if (!l || !canView(actor, l)) throw notFound('Lead');
    return l;
  }

  function lock(d: DbState, actor: User, id: string, expectedVersion?: number) {
    const l = visible(d, actor, id);
    if (expectedVersion !== undefined && l.version !== expectedVersion) throw conflict('This lead was changed by someone else. Refresh and try again.');
    return l;
  }

  function touch(l: Lead) {
    l.version += 1;
    l.updatedAt = iso();
    l.lastActivityAt = l.updatedAt;
  }

  function text(v: string | undefined | null, field: string) {
    const t = (v ?? '').trim();
    if (!t) throw badRequest('VALIDATION_FAILED', `${field} is required.`);
    return t;
  }

  /** Capture: dedupe, then create and route. actor=null means an integration (portal/webhook). */
  function intake(d: DbState, rid: string, actor: User | null, input: LeadInput): { lead: Lead; duplicate: boolean } {
    const name = text(input.name, 'Name');
    const phone = normalisePhone(input.phone);
    if (phone.length !== 10) throw badRequest('INVALID_PHONE', 'Enter a 10-digit mobile number.');
    if (!SOURCES.includes(input.source)) throw badRequest('INVALID_SOURCE', 'Pick a lead source.');
    const email = (input.email ?? '').trim().toLowerCase();
    if (input.projectId && !d.projects.some((p) => p.id === input.projectId)) throw badRequest('INVALID_PROJECT', 'Unknown project.');

    const dup = d.leads.find((l) => normalisePhone(l.phone) === phone || (email && l.email.toLowerCase() === email));
    if (dup && dup.status !== 'CONVERTED') {
      dup.reEnquiryCount += 1;
      dup.lastEnquiryAt = iso();
      if (!dup.projectId && input.projectId) dup.projectId = input.projectId;
      if (!dup.email && email) dup.email = email;
      event(d, dup.id, 'RE_ENQUIRY', actor, { source: input.source, campaign: input.campaign ?? '', projectId: input.projectId ?? null });
      if (dup.status === 'LOST') {
        event(d, dup.id, 'STATUS', actor, { from: 'LOST', to: 'NEW', reason: 'Enquired again' });
        dup.status = 'NEW';
        dup.lostReason = null;
        dup.firstContactedAt = null;
      }
      touch(dup);
      ctx.audit(d, rid, actor, 'lead.re_enquiry', 'lead', dup.id, null, null, { source: input.source, count: dup.reEnquiryCount });
      return { lead: dup, duplicate: true };
    }

    d.seq.lead += 1;
    const t = iso();
    const lead: Lead = {
      id: ctx.nextId(d, 'lead'),
      leadCode: `LD-${ctx.now().getFullYear()}-${String(d.seq.lead).padStart(6, '0')}`,
      name,
      phone: `+91 ${phone.slice(0, 5)} ${phone.slice(5)}`,
      email,
      source: input.source,
      campaign: input.campaign?.trim() ?? '',
      projectId: input.projectId ?? null,
      requirement: {
        propertyType: input.requirement?.propertyType ?? null,
        budgetMin: input.requirement?.budgetMin ?? null,
        budgetMax: input.requirement?.budgetMax ?? null,
        location: input.requirement?.location?.trim() ?? '',
      },
      status: 'NEW',
      zoneId: null,
      assigneeId: null,
      assignedByRuleId: null,
      reEnquiryCount: 0,
      lastEnquiryAt: t,
      firstContactedAt: null,
      lastActivityAt: t,
      nextFollowUpAt: null,
      nextFollowUpNote: '',
      lostReason: null,
      convertedAssetId: null,
      convertedAt: null,
      version: 1,
      createdAt: t,
      updatedAt: t,
    };
    d.leads.push(lead);
    event(d, lead.id, 'CREATED', actor, { source: lead.source, campaign: lead.campaign, capturedBy: actor ? 'user' : 'integration' });
    if (input.note?.trim()) event(d, lead.id, 'NOTE', actor, { text: input.note.trim() });

    let r: RoutingResult;
    if (actor?.role === 'EMPLOYEE') {
      r = { ruleId: null, ruleName: null, zoneId: actor.zoneId, assigneeId: actor.id, explanation: 'Captured by the employee' };
    } else if (actor?.role === 'ZONE_ADMIN') {
      const routed = routeLead(d, input, false);
      r = routed.zoneId === actor.zoneId ? routeLead(d, input, true) : { ruleId: null, ruleName: null, zoneId: actor.zoneId, assigneeId: null, explanation: 'Captured by the Zone Admin → zone pool' };
    } else {
      r = routeLead(d, input, true);
    }
    lead.zoneId = r.zoneId;
    lead.assigneeId = r.assigneeId;
    lead.assignedByRuleId = r.ruleId;
    if (r.assigneeId) event(d, lead.id, 'ASSIGNED', actor, { employeeId: r.assigneeId, ruleId: r.ruleId, ruleName: r.ruleName, explanation: r.explanation });
    else if (r.zoneId) event(d, lead.id, 'MOVED_TO_POOL', actor, { zoneId: r.zoneId, ruleId: r.ruleId, explanation: r.explanation });
    ctx.audit(d, rid, actor, 'lead.create', 'lead', lead.id, null, null, { leadCode: lead.leadCode, source: lead.source, zoneId: r.zoneId, employeeId: r.assigneeId, rule: r.ruleName });
    return { lead, duplicate: false };
  }

  function bucketOf(dueAt: string): LeadFollowUp['bucket'] {
    const t = ctx.now().getTime();
    const due = new Date(dueAt).getTime();
    const endToday = istDayStart(ctx.now()) + 86400000;
    if (due < t) return 'overdue';
    if (due < endToday) return 'today';
    if (due < t + 7 * 86400000) return 'upcoming';
    return 'later';
  }

  // ---------- rule validation ----------
  function validateRule(d: DbState, actor: User, input: RuleInput) {
    const name = text(input.name, 'Rule name');
    const a = input.action;
    const zone = d.zones.find((z) => z.id === a.zoneId && z.status === 'ACTIVE');
    if (!zone) throw badRequest('INVALID_ZONE', 'Pick an active zone.');
    if (actor.role === 'ZONE_ADMIN' && a.zoneId !== actor.zoneId) throw forbidden('Zone Admins can only route leads into their own zone.');
    const inZone = (id: string) => eligibleEmployees(d, a.zoneId).some((u) => u.id === id);
    if (a.type === 'USER' && !inZone(a.employeeId)) throw badRequest('EMPLOYEE_NOT_IN_ZONE', 'Pick an active employee of that zone.');
    if (a.type === 'ROUND_ROBIN' && a.employeeIds.some((id) => !inZone(id))) throw badRequest('EMPLOYEE_NOT_IN_ZONE', 'Every employee must belong to that zone.');
    if (a.type === 'PERCENT') {
      if (!a.split.length) throw badRequest('SPLIT_EMPTY', 'Add at least one employee to the split.');
      if (a.split.some((s) => !inZone(s.employeeId))) throw badRequest('EMPLOYEE_NOT_IN_ZONE', 'Every employee must belong to that zone.');
      const sum = a.split.reduce((x, s) => x + s.percent, 0);
      if (Math.round(sum) !== 100) throw badRequest('SPLIT_NOT_100', `Percentages must add up to 100 (now ${sum}).`);
    }
    const c = input.conditions;
    if (c.budgetMin && c.budgetMax && c.budgetMin > c.budgetMax) throw badRequest('BUDGET_RANGE', 'Minimum budget is above maximum.');
    return name;
  }

  function visibleRule(d: DbState, actor: User, id: string) {
    const r = d.assignmentRules.find((x) => x.id === id);
    if (!r) throw notFound('Rule');
    if (actor.role === 'ZONE_ADMIN' && r.action.zoneId !== actor.zoneId) throw notFound('Rule');
    if (actor.role === 'EMPLOYEE') throw forbidden();
    return r;
  }

  function forUser(userId: string) {
    const me = () => ctx.requireActor(ctx.getState(), userId);
    const S = () => ctx.getState();
    /** Actor for writes: also enforces the optional clock-in rule for employees. */
    const writer = (d: DbState) => {
      const a = ctx.requireActor(d, userId);
      assertClockedIn(d, a, ctx.now());
      return a;
    };

    return {
      projects(): Project[] {
        me();
        return S().projects.filter((p) => p.active);
      },
      projectName(id: string | null) {
        me();
        return S().projects.find((p) => p.id === id)?.name ?? '—';
      },

      listLeads(filter: { q?: string; status?: LeadStatus | ''; source?: LeadSource | ''; bucket?: LeadBucket; assigneeId?: string } = {}): LeadView[] {
        const actor = me();
        const d = S();
        const q = filter.q?.trim().toLowerCase();
        return scoped(d, actor)
          .map((l) => view(d, l))
          .filter((l) => !filter.status || l.status === filter.status)
          .filter((l) => !filter.source || l.source === filter.source)
          .filter((l) => !filter.assigneeId || l.assigneeId === filter.assigneeId)
          .filter((l) => {
            switch (filter.bucket ?? 'all') {
              case 'unassigned':
                return !l.assigneeId && OPEN(l.status);
              case 're_enquired':
                return l.reEnquiryCount > 0 && OPEN(l.status);
              case 'escalated':
                return l.sla === 'escalated' || l.sla === 'breached';
              case 'hot':
                return l.band === 'hot';
              case 'follow_up':
                return !!l.nextFollowUpAt && OPEN(l.status);
              default:
                return true;
            }
          })
          .filter((l) => !q || [l.leadCode, l.name, l.phone, l.email, l.campaign].some((f) => f.toLowerCase().includes(q)))
          .sort((a, b) => b.lastEnquiryAt.localeCompare(a.lastEnquiryAt));
      },

      getLead(id: string): LeadView {
        const actor = me();
        return view(S(), visible(S(), actor, id));
      },

      leadTimeline(id: string): LeadEvent[] {
        const actor = me();
        visible(S(), actor, id);
        return S()
          .leadEvents.filter((e) => e.leadId === id)
          .sort((a, b) => b.at.localeCompare(a.at));
      },

      leadScore(id: string): { score: number; band: ScoreBand; lines: ScoreLine[] } {
        const actor = me();
        const l = visible(S(), actor, id);
        return scoreLead(l, S().leadEvents.filter((e) => e.leadId === id), ctx.now().getTime());
      },

      allowedLeadTransitions(id: string): LeadStatus[] {
        const actor = me();
        return LEAD_TRANSITIONS[visible(S(), actor, id).status];
      },

      /** Manual capture (walk-in, phone call). Employees' captures are assigned to themselves. */
      createLead(input: LeadInput) {
        return ctx.tx((d, rid) => intake(d, rid, writer(d), input));
      },

      /** Simulates a burst from portals/ads, like a webhook. About 1 in 4 are repeat enquiries. */
      simulateIncomingLeads(count = 8) {
        return ctx.tx((d, rid) => {
          const actor = writer(d);
          if (actor.role !== 'SUPER_ADMIN') throw forbidden();
          const results = [];
          for (let i = 0; i < count; i++) {
            const existing = d.leads.filter((l) => l.status !== 'CONVERTED');
            const repeat = existing.length > 0 && Math.random() < 0.25;
            const input = repeat ? repeatEnquiry(existing[Math.floor(Math.random() * existing.length)], d.projects) : randomLeadInput(d.projects);
            results.push(intake(d, rid, null, input));
          }
          return { created: results.filter((r) => !r.duplicate).length, reEnquiries: results.filter((r) => r.duplicate).length };
        });
      },

      assignableLeadEmployees(id: string): User[] {
        const actor = me();
        const l = visible(S(), actor, id);
        if (actor.role === 'EMPLOYEE') throw forbidden();
        return S().users.filter(
          (u) => u.role === 'EMPLOYEE' && u.status === 'ACTIVE' && u.id !== l.assigneeId && (actor.role === 'SUPER_ADMIN' || u.zoneId === actor.zoneId),
        );
      },

      assignLead(id: string, employeeId: string, reason: string, expectedVersion: number) {
        return ctx.tx((d, rid) => {
          const actor = writer(d);
          if (actor.role === 'EMPLOYEE') throw forbidden();
          const l = lock(d, actor, id, expectedVersion);
          if (!OPEN(l.status)) throw blocked('LEAD_CLOSED', 'Re-open the lead first.');
          const emp = d.users.find((u) => u.id === employeeId);
          if (!emp || emp.role !== 'EMPLOYEE' || emp.status !== 'ACTIVE') throw badRequest('INVALID_EMPLOYEE', 'Pick an active employee.');
          if (actor.role === 'ZONE_ADMIN' && emp.zoneId !== actor.zoneId) throw badRequest('EMPLOYEE_NOT_IN_ZONE', 'Pick an employee of your zone.');
          const prev = { zoneId: l.zoneId, employeeId: l.assigneeId };
          const isReassign = !!l.assigneeId;
          if (isReassign) text(reason, 'Reason');
          l.zoneId = emp.zoneId;
          l.assigneeId = emp.id;
          l.assignedByRuleId = null;
          touch(l);
          event(d, l.id, isReassign ? 'REASSIGNED' : 'ASSIGNED', actor, { employeeId: emp.id, fromEmployeeId: prev.employeeId, reason: reason.trim() });
          ctx.audit(d, rid, actor, isReassign ? 'lead.reassign' : 'lead.assign', 'lead', l.id, null, prev, { zoneId: l.zoneId, employeeId: emp.id, reason: reason.trim() });
          return view(d, l);
        });
      },

      moveLeadToPool(id: string, zoneId: string, reason: string, expectedVersion: number) {
        return ctx.tx((d, rid) => {
          const actor = writer(d);
          if (actor.role === 'EMPLOYEE') throw forbidden();
          const l = lock(d, actor, id, expectedVersion);
          if (actor.role === 'ZONE_ADMIN' && zoneId !== actor.zoneId) throw forbidden('You can only move leads within your zone.');
          if (!d.zones.some((z) => z.id === zoneId && z.status === 'ACTIVE')) throw badRequest('INVALID_ZONE', 'Pick an active zone.');
          const why = text(reason, 'Reason');
          const prev = { zoneId: l.zoneId, employeeId: l.assigneeId };
          l.zoneId = zoneId;
          l.assigneeId = null;
          touch(l);
          event(d, l.id, 'MOVED_TO_POOL', actor, { zoneId, fromEmployeeId: prev.employeeId, reason: why });
          ctx.audit(d, rid, actor, 'lead.move_to_pool', 'lead', l.id, null, prev, { zoneId, employeeId: null, reason: why });
          return view(d, l);
        });
      },

      changeLeadStatus(id: string, to: LeadStatus, reason: string, expectedVersion: number) {
        return ctx.tx((d, rid) => {
          const actor = writer(d);
          const l = lock(d, actor, id, expectedVersion);
          if (!LEAD_TRANSITIONS[l.status].includes(to)) throw blocked('INVALID_TRANSITION', `A lead can’t move from ${l.status} to ${to}.`);
          if (leadTransitionNeedsReason(l.status, to)) text(reason, 'Reason');
          const from = l.status;
          l.status = to;
          l.lostReason = to === 'LOST' ? reason.trim() : null;
          if (to === 'LOST') {
            l.nextFollowUpAt = null;
            l.nextFollowUpNote = '';
          }
          touch(l);
          event(d, l.id, 'STATUS', actor, { from, to, reason: reason.trim() });
          ctx.audit(d, rid, actor, 'lead.status_change', 'lead', l.id, null, { status: from }, { status: to, reason: reason.trim() });
          return view(d, l);
        });
      },

      logContact(id: string, input: { channel: ContactChannel; outcome: ContactOutcome; note?: string; nextFollowUpAt?: string | null; template?: string }) {
        return ctx.tx((d, rid) => {
          const actor = writer(d);
          const l = visible(d, actor, id);
          if (!OPEN(l.status)) throw blocked('LEAD_CLOSED', 'Re-open the lead to log contact.');
          const first = !l.firstContactedAt;
          if (first) l.firstContactedAt = iso();
          event(d, l.id, 'CONTACT', actor, {
            channel: input.channel,
            outcome: input.outcome,
            note: input.note?.trim() ?? '',
            template: input.template ?? null,
            responseMinutes: first ? Math.round((Date.parse(l.firstContactedAt!) - Date.parse(l.lastEnquiryAt)) / 60000) : null,
          });
          if (l.status === 'NEW' && REACHED_OUTCOMES.includes(input.outcome)) {
            l.status = 'CONTACTED';
            event(d, l.id, 'STATUS', actor, { from: 'NEW', to: 'CONTACTED', reason: 'First contact' });
          }
          if (input.nextFollowUpAt) {
            l.nextFollowUpAt = new Date(input.nextFollowUpAt).toISOString();
            l.nextFollowUpNote = input.note?.trim() ?? '';
            event(d, l.id, 'FOLLOW_UP_SET', actor, { at: l.nextFollowUpAt, note: l.nextFollowUpNote });
          }
          touch(l);
          ctx.audit(d, rid, actor, 'lead.contact', 'lead', l.id, null, null, { channel: input.channel, outcome: input.outcome });
          return view(d, l);
        });
      },

      setLeadFollowUp(id: string, at: string | null, note: string) {
        return ctx.tx((d) => {
          const actor = writer(d);
          const l = visible(d, actor, id);
          if (!OPEN(l.status)) throw blocked('LEAD_CLOSED', 'Re-open the lead first.');
          l.nextFollowUpAt = at ? new Date(at).toISOString() : null;
          l.nextFollowUpNote = note.trim();
          touch(l);
          event(d, l.id, 'FOLLOW_UP_SET', actor, { at: l.nextFollowUpAt, note: l.nextFollowUpNote });
          return view(d, l);
        });
      },

      completeLeadFollowUp(id: string, note = '') {
        return ctx.tx((d) => {
          const actor = writer(d);
          const l = visible(d, actor, id);
          if (!l.nextFollowUpAt) throw blocked('NO_FOLLOW_UP', 'There is no follow-up on this lead.');
          event(d, l.id, 'FOLLOW_UP_DONE', actor, { dueAt: l.nextFollowUpAt, note: note.trim() || l.nextFollowUpNote });
          l.nextFollowUpAt = null;
          l.nextFollowUpNote = '';
          touch(l);
          return view(d, l);
        });
      },

      addLeadNote(id: string, note: string) {
        return ctx.tx((d) => {
          const actor = writer(d);
          const l = visible(d, actor, id);
          event(d, l.id, 'NOTE', actor, { text: text(note, 'Note') });
          touch(l);
          return view(d, l);
        });
      },

      /** Values for WhatsApp templates. */
      templateVars(id: string): Record<string, string> {
        const actor = me();
        const l = visible(S(), actor, id);
        const p = S().projects.find((x) => x.id === l.projectId);
        return {
          name: l.name.split(' ')[0],
          agent: actor.fullName,
          project: p?.name ?? 'our projects',
          location: p?.location ?? (l.requirement.location || 'Bengaluru'),
        };
      },

      leadFollowUps(): LeadFollowUp[] {
        const actor = me();
        const d = S();
        return scoped(d, actor)
          .filter((l) => l.nextFollowUpAt && OPEN(l.status))
          .map((l) => ({ lead: view(d, l), dueAt: l.nextFollowUpAt!, note: l.nextFollowUpNote, bucket: bucketOf(l.nextFollowUpAt!) }))
          .sort((a, b) => a.dueAt.localeCompare(b.dueAt));
      },

      leadStats() {
        const actor = me();
        const d = S();
        const leads = scoped(d, actor).map((l) => view(d, l));
        const open = leads.filter((l) => OPEN(l.status));
        const startToday = istDayStart(ctx.now());
        return {
          open: open.length,
          newToday: leads.filter((l) => Date.parse(l.createdAt) >= startToday).length,
          needsResponse: open.filter((l) => l.sla === 'breached' || l.sla === 'escalated').length,
          escalated: open.filter((l) => l.sla === 'escalated').length,
          hot: open.filter((l) => l.band === 'hot').length,
          unassigned: open.filter((l) => !l.assigneeId).length,
          reEnquired: open.filter((l) => l.reEnquiryCount > 0).length,
        };
      },

      // ---------- export ----------
      /** Owners the user can filter an export by, with lead counts. Employees only see themselves. */
      leadExportOwners(): { id: string; name: string; count: number }[] {
        const actor = me();
        const d = S();
        const leads = scoped(d, actor);
        if (actor.role === 'EMPLOYEE') return [{ id: actor.id, name: actor.fullName, count: leads.length }];
        const counts = new Map<string, number>();
        for (const l of leads) counts.set(l.assigneeId ?? 'none', (counts.get(l.assigneeId ?? 'none') ?? 0) + 1);
        return [...counts.entries()]
          .map(([id, count]) => ({ id, count, name: id === 'none' ? 'Unassigned / zone pool' : (d.users.find((u) => u.id === id)?.fullName ?? id) }))
          .sort((a, b) => (a.id === 'none' ? 1 : b.id === 'none' ? -1 : a.name.localeCompare(b.name)));
      },

      /**
       * Leads to export, limited to what this user may see. `dryRun` only counts (for the
       * live preview); a real export is written to the audit log.
       */
      exportLeads(opts: LeadExportOptions, { dryRun = false } = {}) {
        const run = (d: DbState, rid: string | null) => {
          const actor = ctx.requireActor(d, userId);
          const range = exportRange(opts);
          if (range.error) throw badRequest('INVALID_RANGE', range.error);
          if (actor.role === 'EMPLOYEE' && opts.assigneeId && opts.assigneeId !== actor.id) throw forbidden('You can only export your own leads.');
          const leads = filterForExport(scoped(d, actor), opts).map((l) => view(d, l));
          if (rid) {
            ctx.audit(d, rid, actor, 'lead.export', 'lead', 'export', null, null, {
              count: leads.length,
              from: opts.from ?? null,
              to: opts.to ?? null,
              assigneeId: opts.assigneeId ?? null,
              status: opts.status ?? 'all',
            });
          }
          return { actor, leads, rows: leads.map((l) => leadExportRow(d, l)) };
        };
        const r = dryRun ? run(S(), null) : ctx.tx((d, rid) => run(d, rid));
        return { count: r.leads.length, columns: LEAD_EXPORT_COLUMNS, rows: r.rows, exportedBy: r.actor.fullName, exportedAt: ctx.now().toISOString() };
      },

      // ---------- assignment rules ----------
      listRules(): AssignmentRule[] {
        const actor = me();
        if (actor.role === 'EMPLOYEE') throw forbidden();
        return S()
          .assignmentRules.filter((r) => actor.role === 'SUPER_ADMIN' || r.action.zoneId === actor.zoneId)
          .sort((a, b) => a.order - b.order);
      },

      saveRule(input: RuleInput): AssignmentRule {
        return ctx.tx((d, rid) => {
          const actor = writer(d);
          if (actor.role === 'EMPLOYEE') throw forbidden();
          const name = validateRule(d, actor, input);
          const conditions: RuleConditions = {
            sources: input.conditions.sources?.length ? [...input.conditions.sources] : undefined,
            projectIds: input.conditions.projectIds?.length ? [...input.conditions.projectIds] : undefined,
            budgetMin: input.conditions.budgetMin || null,
            budgetMax: input.conditions.budgetMax || null,
          };
          if (input.id) {
            const r = visibleRule(d, actor, input.id);
            const prev = { name: r.name, active: r.active, conditions: r.conditions, action: r.action, zoneId: r.action.zoneId };
            r.name = name;
            r.active = input.active;
            r.conditions = conditions;
            r.action = structuredClone(input.action);
            r.updatedAt = iso();
            ctx.audit(d, rid, actor, 'rule.update', 'assignment_rule', r.id, null, prev, { name, active: r.active, conditions, action: r.action, zoneId: r.action.zoneId });
            return r;
          }
          const r: AssignmentRule = {
            id: ctx.nextId(d, 'rule'),
            name,
            order: Math.max(0, ...d.assignmentRules.map((x) => x.order)) + 1,
            active: input.active,
            conditions,
            action: structuredClone(input.action),
            createdBy: actor.id,
            createdAt: iso(),
            updatedAt: iso(),
          };
          d.assignmentRules.push(r);
          ctx.audit(d, rid, actor, 'rule.create', 'assignment_rule', r.id, null, null, { name, active: r.active, conditions, action: r.action, zoneId: r.action.zoneId });
          return r;
        });
      },

      setRuleActive(id: string, active: boolean) {
        return ctx.tx((d, rid) => {
          const actor = writer(d);
          const r = visibleRule(d, actor, id);
          const prev = { active: r.active, zoneId: r.action.zoneId };
          r.active = active;
          r.updatedAt = iso();
          ctx.audit(d, rid, actor, active ? 'rule.activate' : 'rule.deactivate', 'assignment_rule', r.id, null, prev, { active, name: r.name, zoneId: r.action.zoneId });
          return r;
        });
      },

      moveRule(id: string, dir: -1 | 1) {
        return ctx.tx((d, rid) => {
          const actor = writer(d);
          if (actor.role !== 'SUPER_ADMIN') throw forbidden('Only a Super Admin can change rule priority.');
          const sorted = [...d.assignmentRules].sort((a, b) => a.order - b.order);
          const i = sorted.findIndex((r) => r.id === id);
          if (i < 0) throw notFound('Rule');
          const j = i + dir;
          if (j < 0 || j >= sorted.length) return sorted[i];
          [sorted[i].order, sorted[j].order] = [sorted[j].order, sorted[i].order];
          ctx.audit(d, rid, actor, 'rule.reorder', 'assignment_rule', id, null, { position: i + 1 }, { position: j + 1, name: sorted[i].name, zoneId: sorted[i].action.zoneId });
          return sorted[i];
        });
      },

      deleteRule(id: string) {
        return ctx.tx((d, rid) => {
          const actor = writer(d);
          const r = visibleRule(d, actor, id);
          d.assignmentRules = d.assignmentRules.filter((x) => x.id !== id);
          ctx.audit(d, rid, actor, 'rule.delete', 'assignment_rule', id, null, { name: r.name, conditions: r.conditions, action: r.action, zoneId: r.action.zoneId }, null);
          return true;
        });
      },

      /** Dry run: who would get a lead like this? Changes nothing. */
      testRouting(input: Pick<LeadInput, 'source' | 'projectId' | 'requirement'>): RoutingResult {
        const actor = me();
        if (actor.role === 'EMPLOYEE') throw forbidden();
        return routeLead(S(), input, false);
      },

      ruleHistory() {
        const actor = me();
        if (actor.role === 'EMPLOYEE') throw forbidden();
        return S()
          .auditLogs.filter((l) => l.action.startsWith('rule.'))
          .filter((l) => actor.role === 'SUPER_ADMIN' || l.newValues?.zoneId === actor.zoneId || l.previousValues?.zoneId === actor.zoneId)
          .slice()
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id);
      },
    };
  }

  return {
    forUser,
    /** Integration entry point (portal/webhook): no user. */
    ingest(input: LeadInput) {
      return ctx.tx((d, rid) => intake(d, rid, null, input));
    },
  };
}

// ---------- dummy lead generator ----------
const FIRST = ['Aarav', 'Vivaan', 'Aditya', 'Ishaan', 'Rohan', 'Karthik', 'Nisha', 'Ananya', 'Priyanka', 'Sneha', 'Divya', 'Rahul', 'Vikram', 'Pooja', 'Manoj', 'Shreya', 'Imran', 'Zara', 'Naveen', 'Kavya'];
const LAST = ['Sharma', 'Reddy', 'Iyer', 'Nair', 'Gowda', 'Patel', 'Menon', 'Rao', 'Khan', 'Joshi', 'Hegde', 'Das', 'Pillai', 'Shetty', 'Kulkarni'];
const CAMPAIGNS: Partial<Record<LeadSource, string[]>> = {
  FACEBOOK_ADS: ['FB – Diwali offer', 'FB – Ready to move'],
  GOOGLE_ADS: ['Search – 2BHK Whitefield', 'Search – Villas Bengaluru'],
  WEBSITE: ['Website – contact form'],
  PORTAL_99ACRES: ['99acres listing'],
  PORTAL_MAGICBRICKS: ['MagicBricks listing'],
  PORTAL_HOUSING: ['Housing.com listing'],
};
type Rng = () => number;

export function randomLeadInput(projects: Project[], rng: Rng = Math.random): LeadInput {
  const pick = <T>(xs: readonly T[]) => xs[Math.floor(rng() * xs.length)];
  const first = pick(FIRST);
  const last = pick(LAST);
  const source = pick(SOURCES);
  const project = rng() < 0.8 ? pick(projects) : null;
  const base = project?.priceFrom ?? pick([5e6, 8e6, 1.2e7, 2.5e7]);
  const withBudget = rng() < 0.75;
  return {
    name: `${first} ${last}`,
    phone: `9${Math.floor(100000000 + rng() * 899999999)}`,
    email: rng() < 0.6 ? `${first}.${last}${Math.floor(rng() * 90 + 10)}@example.com`.toLowerCase() : '',
    source,
    campaign: pick(CAMPAIGNS[source] ?? ['']),
    projectId: project?.id ?? null,
    requirement: {
      propertyType: project?.propertyType ?? pick(['APARTMENT', 'VILLA', 'PLOT'] as const),
      budgetMin: withBudget ? Math.round(base * 0.9) : null,
      budgetMax: withBudget ? Math.round(base * 1.3) : null,
      location: project?.location ?? pick(['Whitefield', 'Sarjapur Road', 'Yeshwanthpur', 'Hebbal']),
    },
  };
}

export function repeatEnquiry(l: Lead, projects: Project[], rng: Rng = Math.random): LeadInput {
  return {
    name: l.name,
    phone: l.phone,
    email: l.email,
    source: SOURCES[Math.floor(rng() * SOURCES.length)],
    campaign: 'Repeat enquiry',
    projectId: rng() < 0.5 ? l.projectId : projects[Math.floor(rng() * projects.length)].id,
    requirement: l.requirement,
  };
}
