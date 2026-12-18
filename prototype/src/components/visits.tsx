import { useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { CalendarCheck2, Crosshair, LocateFixed, MapPin, MapPinOff, Navigation, ShieldCheck, ShieldAlert, XCircle, UserX } from 'lucide-react';
import type { Api } from '../mock/backend';
import type { VisitView } from '../mock/field';
import { VISIT_OUTCOME_LABEL } from '../mock/field';
import type { GeoPoint, VisitOutcome, VisitStatus } from '../mock/types';
import { Badge, Button, Field, Input, Modal, Select, Textarea, cx, useAction, useToast } from './ui';
import { fmtDateTime, fmtRelative, fromLocalInput, toLocalInput } from '../lib/format';

const STATUS_STYLE: Record<VisitStatus, { label: string; cls: string }> = {
  SCHEDULED: { label: 'Scheduled', cls: 'bg-sky-50 text-sky-800 ring-sky-200' },
  COMPLETED: { label: 'Completed', cls: 'bg-emerald-50 text-emerald-800 ring-emerald-200' },
  CANCELLED: { label: 'Cancelled', cls: 'bg-slate-100 text-slate-500 ring-slate-200' },
  NO_SHOW: { label: 'No-show', cls: 'bg-orange-50 text-orange-800 ring-orange-200' },
};

export function VisitStatusBadge({ status }: { status: VisitStatus }) {
  return <Badge className={STATUS_STYLE[status].cls}>{STATUS_STYLE[status].label}</Badge>;
}

export function CheckInBadge({ visit }: { visit: VisitView }) {
  if (!visit.checkIn) return visit.status === 'COMPLETED' ? <Badge className="bg-amber-50 text-amber-800 ring-amber-200"><MapPinOff size={12} /> No check-in</Badge> : null;
  return visit.checkIn.verified ? (
    <Badge className="bg-emerald-50 text-emerald-800 ring-emerald-200">
      <ShieldCheck size={12} /> Verified · {visit.checkIn.distanceM} m
    </Badge>
  ) : (
    <Badge className="bg-red-50 text-red-700 ring-red-200">
      <ShieldAlert size={12} /> Outside area · {(visit.checkIn.distanceM / 1000).toFixed(1)} km
    </Badge>
  );
}

/** One visit with the actions the current user may take. */
export function VisitRow({ api, visit, showLead = true }: { api: Api; visit: VisitView; showLead?: boolean }) {
  const me = api.me();
  const [dialog, setDialog] = useState<null | 'checkin' | 'complete' | 'cancel' | 'noshow'>(null);
  const mine = visit.employeeId === me.id;
  const canManage = mine || me.role !== 'EMPLOYEE';
  const open = visit.status === 'SCHEDULED';
  const overdue = open && Date.parse(visit.scheduledAt) < Date.now() - 3600000;
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 py-3">
      <div className="flex min-w-0 gap-3">
        <div className={cx('grid h-11 w-11 shrink-0 place-items-center rounded-lg text-center leading-none', open ? 'bg-teal-50 text-teal-800' : 'bg-slate-100 text-slate-500')}>
          <span>
            <span className="block text-[10px] uppercase">{new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', month: 'short' }).format(new Date(visit.scheduledAt))}</span>
            <span className="block text-base font-semibold">{new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric' }).format(new Date(visit.scheduledAt))}</span>
          </span>
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            {showLead ? (
              <Link to={`/leads/${visit.leadId}`} className="text-sm font-medium text-slate-900 hover:underline">
                {visit.leadName}
              </Link>
            ) : (
              <span className="text-sm font-medium text-slate-900">{visit.projectName}</span>
            )}
            <VisitStatusBadge status={visit.status} />
            <CheckInBadge visit={visit} />
            {overdue && <Badge className="bg-red-50 text-red-700 ring-red-200">Overdue</Badge>}
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            <MapPin size={11} className="mr-0.5 inline" />
            {showLead && `${visit.projectName}, `}
            {visit.projectLocation} · {fmtDateTime(visit.scheduledAt)} ({fmtRelative(visit.scheduledAt)})
            {me.role !== 'EMPLOYEE' && ` · ${visit.employeeName}`}
          </p>
          {visit.outcome && <p className="mt-0.5 text-xs text-slate-600">Outcome: {VISIT_OUTCOME_LABEL[visit.outcome]}</p>}
          {visit.cancelReason && <p className="mt-0.5 text-xs text-slate-500">{visit.status === 'NO_SHOW' ? 'No-show' : 'Cancelled'}: {visit.cancelReason}</p>}
          {visit.notes && <p className="mt-0.5 whitespace-pre-line text-xs text-slate-500">{visit.notes}</p>}
        </div>
      </div>
      {open && canManage && (
        <div className="flex flex-wrap gap-1.5">
          {mine && !visit.checkIn && (
            <Button size="sm" variant="primary" onClick={() => setDialog('checkin')}>
              <LocateFixed size={14} /> Check in
            </Button>
          )}
          <Button size="sm" variant={visit.checkIn ? 'primary' : 'secondary'} onClick={() => setDialog('complete')}>
            <CalendarCheck2 size={14} /> Complete
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setDialog('noshow')} title="Customer didn’t turn up">
            <UserX size={14} />
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setDialog('cancel')} title="Cancel visit">
            <XCircle size={14} />
          </Button>
        </div>
      )}
      {dialog === 'checkin' && <CheckInDialog api={api} visit={visit} onClose={() => setDialog(null)} />}
      {dialog === 'complete' && <CompleteVisitDialog api={api} visit={visit} onClose={() => setDialog(null)} />}
      {(dialog === 'cancel' || dialog === 'noshow') && <CancelVisitDialog api={api} visit={visit} noShow={dialog === 'noshow'} onClose={() => setDialog(null)} />}
    </div>
  );
}

export function ScheduleVisitDialog({ api, leadId, defaultProjectId, onClose }: { api: Api; leadId: string; defaultProjectId: string | null; onClose: () => void }) {
  const run = useAction();
  const projects = api.projects();
  const lead = api.getLead(leadId);
  const zoneProjects = projects.filter((p) => !lead.zoneId || p.zoneId === lead.zoneId);
  const [projectId, setProjectId] = useState(defaultProjectId ?? zoneProjects[0]?.id ?? projects[0]?.id ?? '');
  const [at, setAt] = useState(() => {
    const d = new Date(Date.now() + 86400000);
    d.setUTCMinutes(0);
    return toLocalInput(d);
  });
  const [notes, setNotes] = useState('');
  return (
    <Modal
      open
      onClose={onClose}
      title="Schedule a site visit"
      description={`With ${lead.name}. The lead moves to “Visit scheduled” and the visit becomes its next follow-up.`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={() => run(() => api.scheduleVisit(leadId, { projectId, scheduledAt: fromLocalInput(at), notes }), 'Site visit scheduled.') && onClose()}>
            Schedule visit
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Project / property" required>
          {(id) => (
            <Select id={id} value={projectId} onChange={(e) => setProjectId(e.target.value)}>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} — {p.location}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="When (IST)" required>{(id) => <Input id={id} type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} />}</Field>
        <Field label="Notes">{(id) => <Textarea id={id} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Bring the price sheet; customer prefers mornings" />}</Field>
      </div>
    </Modal>
  );
}

type Locating = 'idle' | 'locating' | 'error';

export function CheckInDialog({ api, visit, onClose }: { api: Api; visit: VisitView; onClose: () => void }) {
  const run = useAction();
  const toast = useToast();
  const [state, setState] = useState<Locating>('idle');
  const [error, setError] = useState('');
  const project = api.projects().find((p) => p.id === visit.projectId)!;
  const radius = api.fieldSettings().geofenceRadiusM;

  const submit = (loc: GeoPoint, simulated: boolean) => {
    const r = run(() => api.checkInVisit(visit.id, loc, simulated));
    if (!r) return;
    toast(
      r.checkIn?.verified
        ? { kind: 'ok', text: `Checked in at ${project.name} — verified (${r.checkIn.distanceM} m from the site).` }
        : { kind: 'err', text: `Checked in ${((r.checkIn?.distanceM ?? 0) / 1000).toFixed(1)} km from the site. The visit is marked “Outside area”.` },
    );
    onClose();
  };

  const useReal = () => {
    if (!('geolocation' in navigator)) {
      setState('error');
      setError('This browser can’t share location.');
      return;
    }
    setState('locating');
    navigator.geolocation.getCurrentPosition(
      (pos) => submit({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: Math.round(pos.coords.accuracy) }, false),
      (err) => {
        setState('error');
        setError(err.code === err.PERMISSION_DENIED ? 'Location permission was denied. Allow it in the browser, or use a demo location below.' : 'Couldn’t get your location. Try again or use a demo location.');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 },
    );
  };

  return (
    <Modal open onClose={onClose} title="Check in at the site" description={`${project.name}, ${project.location}. You must be within ${radius} m of the site for the visit to count as verified.`}>
      <div className="space-y-4">
        <div className="relative mx-auto grid h-36 w-36 place-items-center">
          {[0, 1, 2].map((i) => (
            <motion.span
              key={i}
              className="absolute inset-0 rounded-full border-2 border-teal-500/40"
              initial={{ scale: 0.4, opacity: 0.8 }}
              animate={state === 'locating' ? { scale: 1, opacity: 0 } : { scale: 0.4 + i * 0.25, opacity: 0.25 }}
              transition={state === 'locating' ? { duration: 1.6, repeat: Infinity, delay: i * 0.5, ease: 'easeOut' } : { duration: 0.4 }}
            />
          ))}
          <span className="relative grid h-12 w-12 place-items-center rounded-full bg-teal-700 text-white shadow-lg">
            <Crosshair size={22} />
          </span>
        </div>
        <Button variant="primary" className="w-full" onClick={useReal} disabled={state === 'locating'}>
          <Navigation size={15} /> {state === 'locating' ? 'Getting your location…' : 'Use my current location'}
        </Button>
        {state === 'error' && <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">{error}</p>}
        <div className="rounded-lg border border-dashed border-slate-300 p-3">
          <p className="text-xs font-medium text-slate-600">Prototype only: simulate a location</p>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <Button size="sm" onClick={() => submit({ lat: project.lat + 0.0004, lng: project.lng + 0.0002, accuracy: 15 }, true)}>
              <ShieldCheck size={14} /> At the site (~50 m)
            </Button>
            <Button size="sm" onClick={() => submit({ lat: project.lat + 0.0135, lng: project.lng, accuracy: 30 }, true)}>
              <ShieldAlert size={14} /> 1.5 km away
            </Button>
          </div>
          <p className="mt-2 text-[11px] text-slate-500">Your real location is probably not at a Bengaluru demo site, so these let you see both results.</p>
        </div>
      </div>
    </Modal>
  );
}

export function CompleteVisitDialog({ api, visit, onClose }: { api: Api; visit: VisitView; onClose: () => void }) {
  const run = useAction();
  const [outcome, setOutcome] = useState<VisitOutcome>('INTERESTED');
  const [notes, setNotes] = useState('');
  return (
    <Modal
      open
      onClose={onClose}
      title="How was the visit?"
      description={visit.checkIn ? (visit.checkIn.verified ? 'Check-in verified at the site.' : 'Check-in was outside the site area; the visit will show as not verified.') : 'You didn’t check in, so the visit will show as not verified.'}
      footer={
        <>
          <Button onClick={onClose}>Back</Button>
          <Button variant="primary" onClick={() => run(() => api.completeVisit(visit.id, outcome, notes), 'Visit completed.') && onClose()}>
            Complete visit
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div role="radiogroup" aria-label="Outcome" className="grid gap-2 sm:grid-cols-3">
          {(Object.keys(VISIT_OUTCOME_LABEL) as VisitOutcome[]).map((o) => (
            <button
              key={o}
              role="radio"
              aria-checked={outcome === o}
              onClick={() => setOutcome(o)}
              className={cx('relative rounded-lg border px-3 py-2.5 text-sm transition-colors', outcome === o ? 'border-teal-700 text-teal-900' : 'border-slate-200 text-slate-600 hover:border-slate-300')}
            >
              {outcome === o && <motion.span layoutId="visit-outcome" className="absolute inset-0 rounded-lg bg-teal-50" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
              <span className="relative">{VISIT_OUTCOME_LABEL[o]}</span>
            </button>
          ))}
        </div>
        <Field label="Notes">{(id) => <Textarea id={id} rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="What did they like? Any objections?" />}</Field>
        {outcome === 'ANOTHER_VISIT' && <p className="text-xs text-slate-500">After completing, schedule the next visit from the lead.</p>}
      </div>
    </Modal>
  );
}

export function CancelVisitDialog({ api, visit, noShow, onClose }: { api: Api; visit: VisitView; noShow: boolean; onClose: () => void }) {
  const run = useAction();
  const [reason, setReason] = useState(noShow ? 'Customer did not turn up' : '');
  return (
    <Modal
      open
      onClose={onClose}
      title={noShow ? 'Mark as no-show' : 'Cancel visit'}
      footer={
        <>
          <Button onClick={onClose}>Back</Button>
          <Button variant="danger" disabled={!reason.trim()} onClick={() => run(() => api.cancelVisit(visit.id, reason, noShow), noShow ? 'Marked as no-show.' : 'Visit cancelled.') && onClose()}>
            {noShow ? 'Mark no-show' : 'Cancel visit'}
          </Button>
        </>
      }
    >
      <Field label="Reason" required>{(id) => <Textarea id={id} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />}</Field>
    </Modal>
  );
}

/** Top-bar clock-in control for employees. */
export function ClockWidget({ api }: { api: Api }) {
  const run = useAction();
  const toast = useToast();
  const rec = api.myAttendanceToday();
  const clockedIn = api.isClockedIn();
  const [busy, setBusy] = useState(false);

  const clockIn = () => {
    setBusy(true);
    const done = (loc: GeoPoint | null) => {
      setBusy(false);
      if (run(() => api.clockIn(loc))) toast({ kind: 'ok', text: loc ? 'Clocked in with your location.' : 'Clocked in (location not shared).' });
    };
    if (!('geolocation' in navigator)) return done(null);
    navigator.geolocation.getCurrentPosition(
      (p) => done({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: Math.round(p.coords.accuracy) }),
      () => done(null),
      { timeout: 6000 },
    );
  };

  return clockedIn && rec ? (
    <Button size="sm" variant="ghost" onClick={() => run(() => api.clockOut(), 'Clocked out. See you tomorrow.')} title="Clock out">
      <span className="relative flex h-2 w-2">
        <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-75 motion-safe:animate-ping" />
        <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
      </span>
      <span className="hidden sm:inline">In since {new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }).format(new Date(rec.clockInAt))}</span>
      <span className="text-slate-400">· Clock out</span>
    </Button>
  ) : (
    <Button size="sm" variant="primary" onClick={clockIn} disabled={busy}>
      <LocateFixed size={14} /> {busy ? 'Clocking in…' : 'Clock in'}
    </Button>
  );
}
