/**
 * Phase 4: site visits with geo-verified check-in, and field attendance.
 * Same guards, transactions and audit as the rest of the mock backend.
 */
import type { AttendanceRecord, DbState, FieldSettings, GeoPoint, Lead, LeadEventType, SiteVisit, User, VisitOutcome } from './types';
import { AppError, badRequest, blocked, forbidden, notFound } from './errors';
import { istDayStart } from './time';
import type { LeadCtx } from './leads';

/** Great-circle distance in metres. */
export function haversineM(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6371000;
  const rad = (x: number) => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}

export function openAttendance(d: DbState, userId: string, now: Date): AttendanceRecord | null {
  const start = istDayStart(now);
  return d.attendance.find((a) => a.userId === userId && Date.parse(a.clockInAt) >= start && !a.clockOutAt) ?? null;
}

/** "Clock in before using the CRM" (optional setting). Applies to employees' field actions. */
export function assertClockedIn(d: DbState, actor: User, now: Date) {
  if (!d.fieldSettings.requireClockIn || actor.role !== 'EMPLOYEE') return;
  if (!openAttendance(d, actor.id, now)) throw new AppError(423, 'CLOCK_IN_REQUIRED', 'Clock in for the day before working on leads.');
}

export function canViewLead(actor: User, l: Lead) {
  if (actor.role === 'SUPER_ADMIN') return true;
  if (actor.role === 'ZONE_ADMIN') return l.zoneId !== null && l.zoneId === actor.zoneId;
  return l.assigneeId === actor.id;
}

export function canViewVisit(actor: User, v: SiteVisit) {
  if (actor.role === 'SUPER_ADMIN') return true;
  if (actor.role === 'ZONE_ADMIN') return v.zoneId === actor.zoneId;
  return v.employeeId === actor.id;
}

export interface VisitView extends SiteVisit {
  leadName: string;
  leadCode: string;
  leadPhone: string;
  projectName: string;
  projectLocation: string;
  employeeName: string;
}

export const VISIT_OUTCOME_LABEL: Record<VisitOutcome, string> = {
  INTERESTED: 'Interested',
  ANOTHER_VISIT: 'Needs another visit',
  NOT_INTERESTED: 'Not interested',
};

const SCHEDULABLE: Lead['status'][] = ['CONTACTED', 'QUALIFIED', 'VISIT_SCHEDULED', 'VISIT_DONE', 'NEGOTIATION'];

export function createFieldModule(ctx: LeadCtx) {
  const iso = () => ctx.now().toISOString();

  function leadEvent(d: DbState, lead: Lead, type: LeadEventType, actor: User, data: Record<string, unknown>) {
    d.leadEvents.push({ id: ctx.nextId(d, 'lev'), leadId: lead.id, type, authorId: actor.id, at: iso(), data });
  }

  function touchLead(l: Lead) {
    l.version += 1;
    l.updatedAt = iso();
    l.lastActivityAt = l.updatedAt;
  }

  function setLeadStatus(d: DbState, l: Lead, to: Lead['status'], actor: User, reason: string) {
    if (l.status === to) return;
    leadEvent(d, l, 'STATUS', actor, { from: l.status, to, reason });
    l.status = to;
  }

  function view(d: DbState, v: SiteVisit): VisitView {
    const lead = d.leads.find((l) => l.id === v.leadId)!;
    const p = d.projects.find((x) => x.id === v.projectId);
    return {
      ...v,
      leadName: lead.name,
      leadCode: lead.leadCode,
      leadPhone: lead.phone,
      projectName: p?.name ?? '—',
      projectLocation: p?.location ?? '',
      employeeName: d.users.find((u) => u.id === v.employeeId)?.fullName ?? '—',
    };
  }

  function visibleVisit(d: DbState, actor: User, id: string) {
    const v = d.siteVisits.find((x) => x.id === id);
    if (!v || !canViewVisit(actor, v)) throw notFound('Site visit');
    return v;
  }

  function forUser(userId: string) {
    const S = () => ctx.getState();
    const me = () => ctx.requireActor(S(), userId);
    const writer = (d: DbState) => {
      const a = ctx.requireActor(d, userId);
      assertClockedIn(d, a, ctx.now());
      return a;
    };

    return {
      // ---------- settings ----------
      fieldSettings(): FieldSettings {
        me();
        return S().fieldSettings;
      },
      setFieldSettings(patch: Partial<FieldSettings>) {
        return ctx.tx((d, rid) => {
          const actor = ctx.requireActor(d, userId);
          if (actor.role !== 'SUPER_ADMIN') throw forbidden();
          if (patch.geofenceRadiusM !== undefined && (patch.geofenceRadiusM < 50 || patch.geofenceRadiusM > 2000))
            throw badRequest('INVALID_RADIUS', 'Radius must be between 50 m and 2,000 m.');
          const prev = { ...d.fieldSettings };
          d.fieldSettings = { ...d.fieldSettings, ...patch };
          ctx.audit(d, rid, actor, 'settings.field', 'settings', 'field', null, prev, { ...d.fieldSettings });
          return d.fieldSettings;
        });
      },

      // ---------- attendance ----------
      myAttendanceToday(): AttendanceRecord | null {
        const actor = me();
        const start = istDayStart(ctx.now());
        const today = S().attendance.filter((a) => a.userId === actor.id && Date.parse(a.clockInAt) >= start);
        return today.find((a) => !a.clockOutAt) ?? today[today.length - 1] ?? null;
      },
      isClockedIn(): boolean {
        return !!openAttendance(S(), me().id, ctx.now());
      },
      clockIn(loc: GeoPoint | null) {
        return ctx.tx((d, rid) => {
          const actor = ctx.requireActor(d, userId);
          if (openAttendance(d, actor.id, ctx.now())) throw blocked('ALREADY_CLOCKED_IN', 'You are already clocked in.');
          const rec: AttendanceRecord = { id: ctx.nextId(d, 'att'), userId: actor.id, zoneId: actor.zoneId, clockInAt: iso(), clockInLoc: loc, clockOutAt: null };
          d.attendance.push(rec);
          ctx.audit(d, rid, actor, 'attendance.clock_in', 'attendance', rec.id, null, null, { located: !!loc });
          return rec;
        });
      },
      clockOut() {
        return ctx.tx((d, rid) => {
          const actor = ctx.requireActor(d, userId);
          const rec = openAttendance(d, actor.id, ctx.now());
          if (!rec) throw blocked('NOT_CLOCKED_IN', 'You are not clocked in.');
          rec.clockOutAt = iso();
          ctx.audit(d, rid, actor, 'attendance.clock_out', 'attendance', rec.id, null, null, null);
          return rec;
        });
      },
      /** Per-person, per-day attendance for the last N days (Super Admin: all; Zone Admin: their zone). */
      attendanceReport(days = 7) {
        const actor = me();
        if (actor.role === 'EMPLOYEE') throw forbidden();
        const d = S();
        const today = istDayStart(ctx.now());
        const people = d.users.filter((u) => u.role === 'EMPLOYEE' && u.status === 'ACTIVE' && (actor.role === 'SUPER_ADMIN' || u.zoneId === actor.zoneId));
        const dayList = Array.from({ length: days }, (_, i) => today - (days - 1 - i) * 86400000);
        return {
          days: dayList,
          rows: people.map((u) => ({
            user: u,
            cells: dayList.map((start) => {
              const recs = d.attendance.filter((a) => a.userId === u.id && Date.parse(a.clockInAt) >= start && Date.parse(a.clockInAt) < start + 86400000);
              if (!recs.length) return null;
              const ms = recs.reduce((t, a) => t + ((a.clockOutAt ? Date.parse(a.clockOutAt) : Math.min(ctx.now().getTime(), start + 86400000)) - Date.parse(a.clockInAt)), 0);
              return { firstIn: recs[0].clockInAt, open: recs.some((a) => !a.clockOutAt), hours: Math.round((ms / 3600000) * 10) / 10, located: recs.some((a) => a.clockInLoc) };
            }),
          })),
        };
      },

      // ---------- site visits ----------
      listVisits(filter: { when?: 'upcoming' | 'past' | 'all'; leadId?: string } = {}): VisitView[] {
        const actor = me();
        const d = S();
        const todayStart = istDayStart(ctx.now());
        return d.siteVisits
          .filter((v) => canViewVisit(actor, v))
          .filter((v) => !filter.leadId || v.leadId === filter.leadId)
          .filter((v) => {
            if (filter.when === 'upcoming') return v.status === 'SCHEDULED' && Date.parse(v.scheduledAt) >= todayStart;
            if (filter.when === 'past') return v.status !== 'SCHEDULED' || Date.parse(v.scheduledAt) < todayStart;
            return true;
          })
          .map((v) => view(d, v))
          .sort((a, b) => (filter.when === 'past' ? b.scheduledAt.localeCompare(a.scheduledAt) : a.scheduledAt.localeCompare(b.scheduledAt)));
      },

      leadVisits(leadId: string): VisitView[] {
        const actor = me();
        const d = S();
        const lead = d.leads.find((l) => l.id === leadId);
        if (!lead || !canViewLead(actor, lead)) throw notFound('Lead');
        return d.siteVisits
          .filter((v) => v.leadId === leadId)
          .map((v) => view(d, v))
          .sort((a, b) => b.scheduledAt.localeCompare(a.scheduledAt));
      },

      scheduleVisit(leadId: string, input: { projectId: string; scheduledAt: string; notes?: string }) {
        return ctx.tx((d, rid) => {
          const actor = writer(d);
          const lead = d.leads.find((l) => l.id === leadId);
          if (!lead || !canViewLead(actor, lead)) throw notFound('Lead');
          if (!SCHEDULABLE.includes(lead.status)) throw blocked('LEAD_NOT_READY', lead.status === 'NEW' ? 'Contact the lead before scheduling a visit.' : 'This lead is closed.');
          if (!lead.assigneeId || !lead.zoneId) throw blocked('LEAD_UNASSIGNED', 'Assign the lead to an employee first.');
          const project = d.projects.find((p) => p.id === input.projectId && p.active);
          if (!project) throw badRequest('INVALID_PROJECT', 'Pick a project.');
          const at = new Date(input.scheduledAt);
          if (Number.isNaN(at.getTime())) throw badRequest('VALIDATION_FAILED', 'Pick a date and time.');
          if (at.getTime() < ctx.now().getTime() - 3600000) throw badRequest('IN_THE_PAST', 'A visit can’t be scheduled in the past.');
          const v: SiteVisit = {
            id: ctx.nextId(d, 'vis'),
            leadId: lead.id,
            projectId: project.id,
            employeeId: lead.assigneeId,
            zoneId: lead.zoneId,
            scheduledAt: at.toISOString(),
            status: 'SCHEDULED',
            checkIn: null,
            outcome: null,
            notes: input.notes?.trim() ?? '',
            cancelReason: null,
            createdBy: actor.id,
            createdAt: iso(),
            completedAt: null,
          };
          d.siteVisits.push(v);
          if (lead.status === 'CONTACTED') setLeadStatus(d, lead, 'QUALIFIED', actor, 'Visit being scheduled');
          if (lead.status === 'QUALIFIED' || lead.status === 'VISIT_DONE') setLeadStatus(d, lead, 'VISIT_SCHEDULED', actor, 'Site visit scheduled');
          lead.nextFollowUpAt = v.scheduledAt;
          lead.nextFollowUpNote = `Site visit at ${project.name}`;
          leadEvent(d, lead, 'VISIT_SCHEDULED', actor, { visitId: v.id, projectId: project.id, at: v.scheduledAt });
          touchLead(lead);
          ctx.audit(d, rid, actor, 'visit.schedule', 'site_visit', v.id, null, null, { leadId: lead.id, projectId: project.id, at: v.scheduledAt });
          return view(d, v);
        });
      },

      checkInVisit(visitId: string, loc: GeoPoint, simulated = false) {
        return ctx.tx((d, rid) => {
          const actor = writer(d);
          const v = visibleVisit(d, actor, visitId);
          if (v.employeeId !== actor.id) throw forbidden('Only the employee doing the visit can check in.');
          if (v.status !== 'SCHEDULED') throw blocked('VISIT_CLOSED', 'This visit is already closed.');
          if (v.checkIn) throw blocked('ALREADY_CHECKED_IN', 'You have already checked in.');
          if (!Number.isFinite(loc.lat) || !Number.isFinite(loc.lng)) throw badRequest('INVALID_LOCATION', 'Location not available.');
          const project = d.projects.find((p) => p.id === v.projectId)!;
          const distanceM = haversineM(loc, project);
          const verified = distanceM <= d.fieldSettings.geofenceRadiusM;
          v.checkIn = { ...loc, at: iso(), distanceM, verified, simulated };
          const lead = d.leads.find((l) => l.id === v.leadId)!;
          leadEvent(d, lead, 'VISIT_CHECK_IN', actor, { visitId: v.id, distanceM, verified, simulated });
          touchLead(lead);
          ctx.audit(d, rid, actor, 'visit.check_in', 'site_visit', v.id, null, null, { distanceM, verified, simulated });
          return view(d, v);
        });
      },

      completeVisit(visitId: string, outcome: VisitOutcome, notes: string) {
        return ctx.tx((d, rid) => {
          const actor = writer(d);
          const v = visibleVisit(d, actor, visitId);
          if (actor.role === 'EMPLOYEE' && v.employeeId !== actor.id) throw forbidden();
          if (v.status !== 'SCHEDULED') throw blocked('VISIT_CLOSED', 'This visit is already closed.');
          v.status = 'COMPLETED';
          v.outcome = outcome;
          v.completedAt = iso();
          if (notes.trim()) v.notes = [v.notes, notes.trim()].filter(Boolean).join('\n');
          const lead = d.leads.find((l) => l.id === v.leadId)!;
          if (lead.status === 'VISIT_SCHEDULED') setLeadStatus(d, lead, 'VISIT_DONE', actor, `Visit outcome: ${VISIT_OUTCOME_LABEL[outcome]}`);
          if (lead.nextFollowUpAt === v.scheduledAt) {
            lead.nextFollowUpAt = null;
            lead.nextFollowUpNote = '';
          }
          leadEvent(d, lead, 'VISIT_COMPLETED', actor, { visitId: v.id, outcome, verified: !!v.checkIn?.verified, notes: notes.trim() });
          touchLead(lead);
          ctx.audit(d, rid, actor, 'visit.complete', 'site_visit', v.id, null, null, { outcome, verified: !!v.checkIn?.verified });
          return view(d, v);
        });
      },

      cancelVisit(visitId: string, reason: string, noShow = false) {
        return ctx.tx((d, rid) => {
          const actor = writer(d);
          const v = visibleVisit(d, actor, visitId);
          if (actor.role === 'EMPLOYEE' && v.employeeId !== actor.id) throw forbidden();
          if (v.status !== 'SCHEDULED') throw blocked('VISIT_CLOSED', 'This visit is already closed.');
          const why = reason.trim();
          if (!why) throw badRequest('VALIDATION_FAILED', 'Reason is required.');
          v.status = noShow ? 'NO_SHOW' : 'CANCELLED';
          v.cancelReason = why;
          const lead = d.leads.find((l) => l.id === v.leadId)!;
          const otherScheduled = d.siteVisits.some((x) => x.leadId === lead.id && x.id !== v.id && x.status === 'SCHEDULED');
          if (lead.status === 'VISIT_SCHEDULED' && !otherScheduled) setLeadStatus(d, lead, 'QUALIFIED', actor, noShow ? 'Visitor did not turn up' : 'Visit cancelled');
          if (lead.nextFollowUpAt === v.scheduledAt) {
            lead.nextFollowUpAt = null;
            lead.nextFollowUpNote = '';
          }
          leadEvent(d, lead, 'VISIT_CANCELLED', actor, { visitId: v.id, reason: why, noShow });
          touchLead(lead);
          ctx.audit(d, rid, actor, noShow ? 'visit.no_show' : 'visit.cancel', 'site_visit', v.id, null, null, { reason: why });
          return view(d, v);
        });
      },
    };
  }

  return { forUser };
}
