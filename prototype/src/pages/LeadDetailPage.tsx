import { useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { BadgeCheck, MapPinned, Plus, ShieldCheck, Ban, PartyPopper } from 'lucide-react';
import { ScheduleVisitDialog, VisitRow } from '../components/visits';
import { VISIT_OUTCOME_LABEL } from '../mock/field';
import { Modal, Select } from '../components/ui';
import { motion } from 'framer-motion';
import {
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  MessageSquareText,
  PhoneCall,
  Repeat2,
  StickyNote,
  UserPlus,
  Users,
  Sparkles,
  ArrowRightLeft,
  Inbox,
  CircleDot,
} from 'lucide-react';
import { useApi } from '../mock/store';
import { AppError } from '../mock/errors';
import type { LeadView } from '../mock/leads';
import {
  CHANNEL_LABEL,
  LEAD_STATUS_LABEL,
  OUTCOME_LABEL,
  PROPERTY_TYPE_LABEL,
  SOURCE_LABEL,
  fmtBudget,
  leadTransitionNeedsReason,
  type ScoreBand,
} from '../mock/leadRules';
import type { LeadEvent, LeadStatus } from '../mock/types';
import { Badge, Button, Card, CardHeader, Empty, Field, Input, Textarea, cx, useAction } from '../components/ui';
import {
  AssignLeadDialog,
  LeadContact,
  LeadReasonDialog,
  LeadStatusBadge,
  ReEnquiryBadge,
  ScoreBadge,
  SlaBadge,
  WhatsAppTemplateDialog,
} from '../components/leads';
import { fmtDateTime, fmtRelative, fromLocalInput, toLocalInput } from '../lib/format';

export function LeadDetailPage() {
  const { id = '' } = useParams();
  const api = useApi()!;
  const me = api.me();
  const run = useAction();
  const [assigning, setAssigning] = useState(false);
  const [templates, setTemplates] = useState(false);
  const [pending, setPending] = useState<LeadStatus | null>(null);
  const [params, setParams] = useSearchParams();
  const [converting, setConverting] = useState(params.get('convert') === '1');
  const [scheduling, setScheduling] = useState(false);

  let lead: LeadView;
  try {
    lead = api.getLead(id);
  } catch (e) {
    if (e instanceof AppError && e.statusCode === 404)
      return (
        <Card className="mx-auto mt-10 max-w-md p-6 text-center">
          <p className="font-medium text-slate-900">Lead not found</p>
          <p className="mt-1 text-sm text-slate-500">It doesn’t exist, or it’s no longer assigned to you or your zone.</p>
          <Link to="/leads" className="mt-4 inline-block text-sm font-medium text-teal-800 underline">
            Back to leads
          </Link>
        </Card>
      );
    throw e;
  }

  const transitions = api.allowedLeadTransitions(lead.id);
  const open = lead.status !== 'LOST' && lead.status !== 'CONVERTED';
  const timeline = api.leadTimeline(lead.id);
  const score = api.leadScore(lead.id);

  const go = (to: LeadStatus) => {
    if (leadTransitionNeedsReason(lead.status, to)) setPending(to);
    else run(() => api.changeLeadStatus(lead.id, to, '', lead.version), `Moved to ${LEAD_STATUS_LABEL[to]}.`);
  };

  return (
    <div>
      <Link to="/leads" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
        <ArrowLeft size={15} /> Leads
      </Link>

      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold tracking-tight text-slate-900">{lead.name}</h1>
            <LeadStatusBadge status={lead.status} />
            <ScoreBadge score={lead.score} band={lead.band} />
            <SlaBadge sla={lead.sla} />
            <ReEnquiryBadge count={lead.reEnquiryCount} />
          </div>
          <p className="mt-1 text-sm text-slate-500">
            <span className="font-mono">{lead.leadCode}</span> · {SOURCE_LABEL[lead.source]}
            {lead.campaign && ` · ${lead.campaign}`} · {lead.assigneeId ? api.userName(lead.assigneeId) : lead.zoneId ? `${api.zoneName(lead.zoneId)} pool` : 'Unassigned'}
          </p>
          {lead.lostReason && <p className="mt-1 text-sm text-slate-600">Lost: {lead.lostReason}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <LeadContact api={api} lead={lead} />
          {open && (
            <Button size="sm" onClick={() => setTemplates(true)}>
              <MessageSquareText size={15} /> WhatsApp template
            </Button>
          )}
          {me.role !== 'EMPLOYEE' && open && (
            <Button size="sm" onClick={() => setAssigning(true)}>
              {lead.assigneeId ? <Users size={15} /> : <UserPlus size={15} />} {lead.assigneeId ? 'Reassign' : 'Assign'}
            </Button>
          )}
        </div>
      </motion.div>

      {/* pipeline stepper */}
      <Card className="mb-4 p-4">
        <Pipeline status={lead.status} />
        {transitions.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
            <span className="text-xs font-medium text-slate-500">Move to:</span>
            {transitions.map((t) => (
              <Button key={t} size="sm" variant={t === 'LOST' ? 'ghost' : 'secondary'} onClick={() => go(t)} className={t === 'LOST' ? 'text-red-700 hover:bg-red-50' : undefined}>
                {lead.status === 'LOST' ? 'Re-open' : LEAD_STATUS_LABEL[t]}
              </Button>
            ))}
            <span className="ml-auto" />
            {['QUALIFIED', 'VISIT_DONE', 'NEGOTIATION'].includes(lead.status) &&
              (me.role === 'EMPLOYEE' ? (
                <span className="text-xs text-slate-500">Ready to book? Ask your Zone Admin to convert it to an asset.</span>
              ) : (
                <Button size="sm" variant="primary" onClick={() => setConverting(true)}>
                  <BadgeCheck size={15} /> Convert to asset
                </Button>
              ))}
          </div>
        )}
      </Card>

      {lead.status === 'CONVERTED' && lead.convertedAssetId && (
        <motion.div initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} className="mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          <PartyPopper size={18} />
          <span className="flex-1">
            Converted on {fmtDateTime(lead.convertedAt)}. The lead is now read-only; work continues on the asset.
          </span>
          <Link to={`/assets/${lead.convertedAssetId}`} className="font-medium underline">
            Open asset
          </Link>
        </motion.div>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <NoteBox leadId={lead.id} />
          <Card>
            <CardHeader title="Timeline" sub="Everything that happened on this lead, newest first." />
            {timeline.length === 0 ? <Empty title="Nothing yet" /> : <Timeline events={timeline} />}
          </Card>
        </div>
        <div className="space-y-4">
          <FollowUpCard lead={lead} />
          <VisitsCard leadId={lead.id} canSchedule={['CONTACTED', 'QUALIFIED', 'VISIT_SCHEDULED', 'VISIT_DONE', 'NEGOTIATION'].includes(lead.status) && !!lead.assigneeId} onSchedule={() => setScheduling(true)} />
          <Card>
            <CardHeader title="Requirement" />
            <dl className="divide-y divide-slate-100 px-4 text-sm">
              <Row label="Phone" value={<a className="text-teal-800 hover:underline" href={`tel:${lead.phone}`}>{lead.phone}</a>} />
              <Row label="Email" value={lead.email || '—'} />
              <Row label="Project" value={api.projectName(lead.projectId)} />
              <Row label="Type" value={lead.requirement.propertyType ? PROPERTY_TYPE_LABEL[lead.requirement.propertyType] : 'Any'} />
              <Row label="Budget" value={fmtBudget(lead.requirement.budgetMin, lead.requirement.budgetMax)} />
              <Row label="Location" value={lead.requirement.location || '—'} />
              <Row label="Zone" value={lead.zoneId ? api.zoneName(lead.zoneId) : 'Not routed'} />
              <Row label="First enquiry" value={fmtDateTime(lead.createdAt)} />
              <Row label="Last enquiry" value={fmtDateTime(lead.lastEnquiryAt)} />
              <Row label="First response" value={lead.firstContactedAt ? `${fmtDateTime(lead.firstContactedAt)}` : 'Not yet'} />
            </dl>
          </Card>
          <Card>
            <CardHeader title="Lead score" sub="Simple points; recalculated on every change." />
            <div className="p-4">
              <ScoreRing score={score.score} band={score.band} />
              <ul className="mt-4 space-y-1.5 text-sm">
                {score.lines.map((l, i) => (
                  <motion.li key={l.label} initial={{ opacity: 0, x: 8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.2 + i * 0.05 }} className="flex justify-between gap-2">
                    <span className="text-slate-600">{l.label}</span>
                    <span className={cx('tabular-nums font-medium', l.points < 0 ? 'text-red-700' : 'text-emerald-700')}>
                      {l.points > 0 ? '+' : ''}
                      {l.points}
                    </span>
                  </motion.li>
                ))}
              </ul>
            </div>
          </Card>
        </div>
      </div>

      {assigning && <AssignLeadDialog api={api} lead={lead} onClose={() => setAssigning(false)} />}
      {scheduling && <ScheduleVisitDialog api={api} leadId={lead.id} defaultProjectId={lead.projectId} onClose={() => setScheduling(false)} />}
      {converting && me.role !== 'EMPLOYEE' && ['QUALIFIED', 'VISIT_DONE', 'NEGOTIATION'].includes(lead.status) && (
        <ConvertDialog
          lead={lead}
          onClose={() => {
            setConverting(false);
            if (params.get('convert')) {
              params.delete('convert');
              setParams(params, { replace: true });
            }
          }}
        />
      )}
      {templates && <WhatsAppTemplateDialog api={api} lead={lead} onClose={() => setTemplates(false)} />}
      {pending && (
        <LeadReasonDialog
          from={lead.status}
          to={pending}
          onClose={() => setPending(null)}
          onConfirm={(reason) => run(() => api.changeLeadStatus(lead.id, pending, reason, lead.version), pending === 'LOST' ? 'Lead marked lost.' : 'Lead re-opened.') !== undefined}
        />
      )}
    </div>
  );
}

function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex justify-between gap-3 py-2">
      <dt className="text-slate-500">{label}</dt>
      <dd className="text-right text-slate-900">{value}</dd>
    </div>
  );
}

const PIPELINE: LeadStatus[] = ['NEW', 'CONTACTED', 'QUALIFIED', 'VISIT_SCHEDULED', 'VISIT_DONE', 'NEGOTIATION'];

function Pipeline({ status }: { status: LeadStatus }) {
  const idx = PIPELINE.indexOf(status);
  const lost = status === 'LOST';
  return (
    <ol className="flex items-center" aria-label={`Pipeline stage: ${LEAD_STATUS_LABEL[status]}`}>
      {PIPELINE.map((s, i) => {
        const done = !lost && i < idx;
        const current = !lost && i === idx;
        return (
          <li key={s} className="flex flex-1 items-center last:flex-none">
            <div className="flex flex-col items-center gap-1">
              <motion.span
                initial={false}
                animate={{ scale: current ? 1.15 : 1 }}
                className={cx(
                  'grid h-7 w-7 place-items-center rounded-full border-2 text-[11px] font-semibold transition-colors',
                  done ? 'border-teal-700 bg-teal-700 text-white' : current ? 'border-teal-700 bg-white text-teal-800' : 'border-slate-200 bg-white text-slate-400',
                  lost && 'opacity-50',
                )}
              >
                {done ? <CheckCircle2 size={14} /> : i + 1}
              </motion.span>
              <span className={cx('hidden text-center text-[11px] sm:block', current ? 'font-medium text-teal-900' : 'text-slate-500')}>{LEAD_STATUS_LABEL[s]}</span>
            </div>
            {i < PIPELINE.length - 1 && (
              <div className="mx-1 h-0.5 flex-1 overflow-hidden rounded bg-slate-200 sm:mb-5">
                <motion.div className="h-full origin-left bg-teal-700" initial={false} animate={{ scaleX: done ? 1 : 0 }} transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }} />
              </div>
            )}
          </li>
        );
      })}
      {lost && <Badge className="ml-3 bg-slate-800 text-white ring-slate-800">Lost</Badge>}
    </ol>
  );
}

const RING_R = 34;
const RING_C = 2 * Math.PI * RING_R;
const RING_COLOR: Record<ScoreBand, string> = { hot: '#e11d48', warm: '#d97706', cold: '#0284c7' };

function ScoreRing({ score, band }: { score: number; band: ScoreBand }) {
  return (
    <div className="flex items-center gap-4">
      <svg width="84" height="84" viewBox="0 0 84 84" role="img" aria-label={`Score ${score} of 100`}>
        <circle cx="42" cy="42" r={RING_R} fill="none" stroke="#e2e8f0" strokeWidth="8" />
        <motion.circle
          cx="42"
          cy="42"
          r={RING_R}
          fill="none"
          stroke={RING_COLOR[band]}
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={RING_C}
          initial={{ strokeDashoffset: RING_C }}
          animate={{ strokeDashoffset: RING_C * (1 - score / 100) }}
          transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1] }}
          transform="rotate(-90 42 42)"
        />
        <text x="42" y="47" textAnchor="middle" className="fill-slate-900 text-lg font-semibold">
          {score}
        </text>
      </svg>
      <div>
        <ScoreBadge score={score} band={band} />
        <p className="mt-1 text-xs text-slate-500">Hot 60+, warm 35–59, cold below 35.</p>
      </div>
    </div>
  );
}

function FollowUpCard({ lead }: { lead: LeadView }) {
  const api = useApi()!;
  const run = useAction();
  const [editing, setEditing] = useState(false);
  const [at, setAt] = useState(toLocalInput(new Date(Date.now() + 86400000)));
  const [note, setNote] = useState('');
  const open = lead.status !== 'LOST' && lead.status !== 'CONVERTED';
  const overdue = lead.nextFollowUpAt && Date.parse(lead.nextFollowUpAt) < Date.now();
  return (
    <Card>
      <CardHeader title="Next follow-up" />
      <div className="p-4">
        {lead.nextFollowUpAt && !editing ? (
          <div>
            <p className={cx('flex items-center gap-2 text-sm font-medium', overdue ? 'text-red-700' : 'text-slate-900')}>
              <CalendarClock size={16} /> {fmtDateTime(lead.nextFollowUpAt)} <span className="font-normal text-slate-500">({fmtRelative(lead.nextFollowUpAt)})</span>
            </p>
            {lead.nextFollowUpNote && <p className="mt-1 text-sm text-slate-600">{lead.nextFollowUpNote}</p>}
            {open && (
              <div className="mt-3 flex gap-2">
                <Button size="sm" variant="primary" onClick={() => run(() => api.completeLeadFollowUp(lead.id), 'Follow-up done.')}>
                  <CheckCircle2 size={14} /> Done
                </Button>
                <Button size="sm" onClick={() => setEditing(true)}>
                  Change
                </Button>
              </div>
            )}
          </div>
        ) : open ? (
          <div className="space-y-3">
            {!lead.nextFollowUpAt && !editing && <p className="text-sm text-slate-500">No follow-up planned.</p>}
            <Field label="When (IST)">{(id) => <Input id={id} type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} />}</Field>
            <Field label="What to do">{(id) => <Input id={id} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Share price list" />}</Field>
            <div className="flex gap-2">
              <Button size="sm" variant="primary" onClick={() => run(() => api.setLeadFollowUp(lead.id, fromLocalInput(at), note), 'Follow-up set.') && setEditing(false)}>
                Set follow-up
              </Button>
              {editing && <Button size="sm" onClick={() => setEditing(false)}>Cancel</Button>}
            </div>
          </div>
        ) : (
          <p className="text-sm text-slate-500">Closed lead.</p>
        )}
      </div>
    </Card>
  );
}

function NoteBox({ leadId }: { leadId: string }) {
  const api = useApi()!;
  const run = useAction();
  const [text, setText] = useState('');
  return (
    <Card className="p-3">
      <form
        className="flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (run(() => api.addLeadNote(leadId, text), 'Note added.')) setText('');
        }}
      >
        <Textarea aria-label="Add a note" rows={1} value={text} onChange={(e) => setText(e.target.value)} placeholder="Add a note…" className="min-h-9 resize-none" />
        <Button type="submit" variant="primary" disabled={!text.trim()}>
          Add
        </Button>
      </form>
    </Card>
  );
}

const EVENT_ICON: Record<LeadEvent['type'], typeof CircleDot> = {
  CREATED: Sparkles,
  RE_ENQUIRY: Repeat2,
  ASSIGNED: UserPlus,
  REASSIGNED: ArrowRightLeft,
  MOVED_TO_POOL: Inbox,
  STATUS: CircleDot,
  CONTACT: PhoneCall,
  NOTE: StickyNote,
  FOLLOW_UP_SET: CalendarClock,
  FOLLOW_UP_DONE: CheckCircle2,
  VISIT_SCHEDULED: MapPinned,
  VISIT_CHECK_IN: ShieldCheck,
  VISIT_COMPLETED: CheckCircle2,
  VISIT_CANCELLED: Ban,
  CONVERTED: BadgeCheck,
};

function Timeline({ events }: { events: LeadEvent[] }) {
  const api = useApi()!;
  const describe = (e: LeadEvent): ReactNode => {
    const d = e.data as Record<string, string | number | null | boolean>;
    switch (e.type) {
      case 'CREATED':
        return <>Enquiry received from <b>{SOURCE_LABEL[d.source as keyof typeof SOURCE_LABEL]}</b>{d.campaign ? ` (${d.campaign})` : ''}</>;
      case 'RE_ENQUIRY':
        return <>Enquired again via <b>{SOURCE_LABEL[d.source as keyof typeof SOURCE_LABEL]}</b>{d.projectId ? ` about ${api.projectName(String(d.projectId))}` : ''}</>;
      case 'ASSIGNED':
        return <>Assigned to <b>{api.userName(String(d.employeeId))}</b>{d.ruleName ? <> by rule “{d.ruleName}”</> : ''}</>;
      case 'REASSIGNED':
        return <>Reassigned from {api.userName(String(d.fromEmployeeId ?? ''))} to <b>{api.userName(String(d.employeeId ?? ''))}</b>{d.reason ? ` — ${d.reason}` : ''}</>;
      case 'MOVED_TO_POOL':
        return <>Sent to the <b>{api.zoneName(String(d.zoneId))}</b> pool{d.reason ? ` — ${d.reason}` : d.explanation ? ` (${d.explanation})` : ''}</>;
      case 'STATUS':
        return <>Status {LEAD_STATUS_LABEL[d.from as LeadStatus]} → <b>{LEAD_STATUS_LABEL[d.to as LeadStatus]}</b>{d.reason ? ` — ${d.reason}` : ''}</>;
      case 'CONTACT':
        return (
          <>
            <b>{CHANNEL_LABEL[d.channel as keyof typeof CHANNEL_LABEL]}</b>: {OUTCOME_LABEL[d.outcome as keyof typeof OUTCOME_LABEL]}
            {d.template ? ` (template “${d.template}”)` : ''}
            {d.note ? ` — ${d.note}` : ''}
            {typeof d.responseMinutes === 'number' && <span className="ml-1 text-slate-500">· first response in {d.responseMinutes} min</span>}
          </>
        );
      case 'NOTE':
        return <span className="whitespace-pre-line">{String(d.text)}</span>;
      case 'FOLLOW_UP_SET':
        return d.at ? <>Follow-up set for <b>{fmtDateTime(String(d.at))}</b>{d.note ? ` — ${d.note}` : ''}</> : <>Follow-up cleared</>;
      case 'FOLLOW_UP_DONE':
        return <>Follow-up done{d.note ? ` — ${d.note}` : ''}</>;
      case 'VISIT_SCHEDULED':
        return <>Site visit scheduled at <b>{api.projectName(String(d.projectId))}</b> for {fmtDateTime(String(d.at))}</>;
      case 'VISIT_CHECK_IN':
        return d.verified ? <>Checked in at the site <b className="text-emerald-700">(verified, {d.distanceM} m)</b>{d.simulated ? ' · demo location' : ''}</> : <>Checked in <b className="text-red-700">{(Number(d.distanceM) / 1000).toFixed(1)} km from the site</b>{d.simulated ? ' · demo location' : ''}</>;
      case 'VISIT_COMPLETED':
        return <>Site visit completed: <b>{VISIT_OUTCOME_LABEL[d.outcome as keyof typeof VISIT_OUTCOME_LABEL]}</b>{d.verified ? '' : ' (not verified)'}{d.notes ? ` — ${d.notes}` : ''}</>;
      case 'VISIT_CANCELLED':
        return <>{d.noShow ? 'Customer didn’t turn up for the visit' : 'Site visit cancelled'}{d.reason ? ` — ${d.reason}` : ''}</>;
      case 'CONVERTED':
        return <>Converted to asset <Link className="font-mono font-medium text-teal-800 hover:underline" to={`/assets/${d.assetId}`}>{String(d.assetCode)}</Link></>;
    }
  };
  return (
    <ol className="relative px-4 py-3">
      <span aria-hidden className="absolute bottom-6 left-[31px] top-6 w-px bg-slate-200" />
      {events.map((e) => {
        const Icon = EVENT_ICON[e.type];
        return (
          <li key={e.id} className="relative flex gap-3 py-2">
            <span className={cx('relative z-10 grid h-8 w-8 shrink-0 place-items-center rounded-full border bg-white', e.type === 'CONTACT' ? 'border-teal-200 text-teal-700' : e.type === 'RE_ENQUIRY' ? 'border-fuchsia-200 text-fuchsia-700' : 'border-slate-200 text-slate-500')}>
              <Icon size={14} />
            </span>
            <div className="min-w-0 flex-1 pt-1">
              <p className="text-sm text-slate-800">{describe(e)}</p>
              <p className="mt-0.5 text-xs text-slate-500">
                {e.authorId ? api.userName(e.authorId) : 'System'} · <time dateTime={e.at} title={fmtDateTime(e.at)}>{fmtRelative(e.at)}</time>
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function VisitsCard({ leadId, canSchedule, onSchedule }: { leadId: string; canSchedule: boolean; onSchedule: () => void }) {
  const api = useApi()!;
  const visits = api.leadVisits(leadId);
  return (
    <Card>
      <CardHeader
        title="Site visits"
        action={
          canSchedule && (
            <Button size="sm" onClick={onSchedule}>
              <Plus size={14} /> Schedule
            </Button>
          )
        }
      />
      {visits.length === 0 ? (
        <Empty title="No visits yet" />
      ) : (
        <div className="divide-y divide-slate-100 px-4">
          {visits.map((v) => (
            <VisitRow key={v.id} api={api} visit={v} showLead={false} />
          ))}
        </div>
      )}
    </Card>
  );
}

function ConvertDialog({ lead, onClose }: { lead: LeadView; onClose: () => void }) {
  const api = useApi()!;
  const run = useAction();
  const navigate = useNavigate();
  const project = api.projects().find((p) => p.id === lead.projectId);
  const types = api.assetTypes();
  const [f, setF] = useState({
    assetTypeId: types.find((t) => t.name === 'Property')?.id ?? types[0]?.id ?? '',
    assetName: `${project?.name ?? 'Property'} — ${lead.name}`,
    address: project ? `${project.name}, ${project.location}` : lead.requirement.location,
    city: 'Bengaluru',
    state: 'Karnataka',
    postalCode: '',
    note: '',
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title="Convert lead to asset"
      description={`Creates an asset for ${lead.name}, assigned to ${api.userName(lead.assigneeId)} in ${api.zoneName(lead.zoneId)}, in one step. The lead becomes read-only and links to the asset.`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            onClick={() => {
              const r = run(() => api.convertLead(lead.id, f, lead.version), 'Lead converted. Asset created and assigned.');
              if (r) navigate(`/assets/${r.asset.id}`);
            }}
          >
            <BadgeCheck size={15} /> Convert
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Asset type" required>
          {(id) => (
            <Select id={id} value={f.assetTypeId} onChange={set('assetTypeId')}>
              {types.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Asset name" required>{(id) => <Input id={id} value={f.assetName} onChange={set('assetName')} />}</Field>
        <div className="sm:col-span-2">
          <Field label="Address / unit" required>{(id) => <Input id={id} value={f.address} onChange={set('address')} placeholder="e.g. Tower B, Unit 1204" />}</Field>
        </div>
        <Field label="City" required>{(id) => <Input id={id} value={f.city} onChange={set('city')} />}</Field>
        <Field label="State" required>{(id) => <Input id={id} value={f.state} onChange={set('state')} />}</Field>
        <Field label="PIN code" required>{(id) => <Input id={id} value={f.postalCode} onChange={set('postalCode')} inputMode="numeric" />}</Field>
        <Field label="Note">{(id) => <Input id={id} value={f.note} onChange={set('note')} placeholder="e.g. Booking amount received" />}</Field>
        <p className="text-xs text-slate-500 sm:col-span-2">Owner name, phone and email are copied from the lead.</p>
      </div>
    </Modal>
  );
}
