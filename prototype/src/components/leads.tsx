import { useState } from 'react';
import { motion } from 'framer-motion';
import { Flame, Snowflake, Sun, Clock, AlertTriangle, CheckCircle2, Repeat2 } from 'lucide-react';
import type { Api } from '../mock/backend';
import type { LeadInput, LeadView } from '../mock/leads';
import {
  CHANNEL_LABEL,
  ESCALATE_AFTER_MIN,
  LEAD_STATUS_LABEL,
  LOST_REASONS,
  OUTCOME_LABEL,
  PROPERTY_TYPE_LABEL,
  RESPOND_WITHIN_MIN,
  SOURCE_LABEL,
  SOURCES,
  WHATSAPP_TEMPLATES,
  renderTemplate,
  type ScoreBand,
  type SlaState,
} from '../mock/leadRules';
import type { ContactChannel, ContactOutcome, LeadSource, LeadStatus, PropertyType } from '../mock/types';
import { Badge, Button, Field, Input, Modal, Select, Textarea, cx, useAction } from './ui';
import { ContactActions, toE164Digits } from './ContactActions';
import { fromLocalInput, toLocalInput } from '../lib/format';

// ---------------- badges ----------------

const LEAD_STATUS_STYLE: Record<LeadStatus, string> = {
  NEW: 'bg-sky-50 text-sky-800 ring-sky-200',
  CONTACTED: 'bg-indigo-50 text-indigo-800 ring-indigo-200',
  QUALIFIED: 'bg-violet-50 text-violet-800 ring-violet-200',
  VISIT_SCHEDULED: 'bg-amber-50 text-amber-800 ring-amber-200',
  VISIT_DONE: 'bg-orange-50 text-orange-800 ring-orange-200',
  NEGOTIATION: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  CONVERTED: 'bg-emerald-700 text-white ring-emerald-700',
  LOST: 'bg-slate-100 text-slate-500 ring-slate-200',
};

export function LeadStatusBadge({ status }: { status: LeadStatus }) {
  return <Badge className={LEAD_STATUS_STYLE[status]}>{LEAD_STATUS_LABEL[status]}</Badge>;
}

const BAND: Record<ScoreBand, { label: string; cls: string; icon: typeof Flame; bar: string }> = {
  hot: { label: 'Hot', cls: 'bg-rose-50 text-rose-700 ring-rose-200', icon: Flame, bar: 'bg-rose-500' },
  warm: { label: 'Warm', cls: 'bg-amber-50 text-amber-800 ring-amber-200', icon: Sun, bar: 'bg-amber-500' },
  cold: { label: 'Cold', cls: 'bg-sky-50 text-sky-800 ring-sky-200', icon: Snowflake, bar: 'bg-sky-500' },
};

export function ScoreBadge({ score, band, compact }: { score: number; band: ScoreBand; compact?: boolean }) {
  const b = BAND[band];
  return (
    <Badge className={b.cls}>
      <b.icon size={12} aria-hidden />
      {compact ? score : `${b.label} · ${score}`}
      {compact && <span className="sr-only"> ({b.label})</span>}
    </Badge>
  );
}

export function ScoreBar({ score, band }: { score: number; band: ScoreBand }) {
  return (
    <div className="flex items-center gap-2" aria-label={`Score ${score} of 100, ${BAND[band].label}`}>
      <div className="h-1.5 w-16 overflow-hidden rounded-full bg-slate-100">
        <motion.div className={cx('h-full origin-left rounded-full', BAND[band].bar)} style={{ width: `${score}%` }} initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }} />
      </div>
      <span className="w-6 text-xs tabular-nums text-slate-600">{score}</span>
    </div>
  );
}

const SLA: Record<SlaState, { label: string; cls: string; icon: typeof Clock } | null> = {
  met: { label: 'Responded', cls: 'bg-emerald-50 text-emerald-700 ring-emerald-200', icon: CheckCircle2 },
  pending: { label: 'Respond now', cls: 'bg-sky-50 text-sky-800 ring-sky-200', icon: Clock },
  breached: { label: `Over ${RESPOND_WITHIN_MIN} min`, cls: 'bg-amber-50 text-amber-800 ring-amber-200', icon: Clock },
  escalated: { label: `Escalated (${ESCALATE_AFTER_MIN}+ min)`, cls: 'bg-red-50 text-red-700 ring-red-200', icon: AlertTriangle },
  'n/a': null,
};

export function SlaBadge({ sla }: { sla: SlaState }) {
  const s = SLA[sla];
  if (!s) return null;
  return (
    <Badge className={s.cls}>
      {sla === 'escalated' ? (
        <span className="relative flex h-2 w-2">
          <span className="absolute inline-flex h-full w-full rounded-full bg-red-500 opacity-75 motion-safe:animate-ping" />
          <span className="relative inline-flex h-2 w-2 rounded-full bg-red-500" />
        </span>
      ) : (
        <s.icon size={12} aria-hidden />
      )}
      {s.label}
    </Badge>
  );
}

export function ReEnquiryBadge({ count }: { count: number }) {
  if (!count) return null;
  return (
    <Badge className="bg-fuchsia-50 text-fuchsia-800 ring-fuchsia-200">
      <Repeat2 size={12} aria-hidden /> Re-enquired ×{count}
    </Badge>
  );
}

export function initials(name: string) {
  return name
    .split(' ')
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

// ---------------- lead contact (Call / WhatsApp / Mail + outcome prompt) ----------------

export function LeadContact({ api, lead, size = 'md' }: { api: Api; lead: LeadView; size?: 'sm' | 'md' }) {
  const [channel, setChannel] = useState<ContactChannel | null>(null);
  const open = lead.status !== 'LOST' && lead.status !== 'CONVERTED';
  const vars = api.templateVars(lead.id);
  return (
    <>
      <ContactActions
        className={size === 'sm' ? 'scale-90' : undefined}
        asset={{ assetCode: lead.leadCode, assetName: vars.project, ownerName: lead.name, ownerContact: lead.phone, ownerEmail: lead.email }}
        whatsappText={renderTemplate(WHATSAPP_TEMPLATES[0].body, vars)}
        onAction={(c) => open && setChannel(c)}
      />
      {channel && <ContactOutcomeDialog api={api} lead={lead} channel={channel} onClose={() => setChannel(null)} />}
    </>
  );
}

const OUTCOMES_FOR: Record<ContactChannel, ContactOutcome[]> = {
  CALL: ['CONNECTED', 'NO_ANSWER', 'CALL_BACK', 'NOT_INTERESTED'],
  WHATSAPP: ['SENT', 'CONNECTED', 'NOT_INTERESTED'],
  EMAIL: ['SENT'],
};

export function ContactOutcomeDialog({
  api,
  lead,
  channel,
  template,
  onClose,
}: {
  api: Api;
  lead: LeadView;
  channel: ContactChannel;
  template?: string;
  onClose: () => void;
}) {
  const run = useAction();
  const [outcome, setOutcome] = useState<ContactOutcome>(OUTCOMES_FOR[channel][0]);
  const [note, setNote] = useState('');
  const [next, setNext] = useState(outcome === 'CALL_BACK' || outcome === 'NO_ANSWER' ? toLocalInput(new Date(Date.now() + 2 * 3600000)) : '');
  return (
    <Modal
      open
      onClose={onClose}
      title="How did it go?"
      description={`${CHANNEL_LABEL[channel]} with ${lead.name}. Logging it keeps the timeline and response time accurate.`}
      footer={
        <>
          <Button onClick={onClose}>Skip</Button>
          <Button
            variant="primary"
            onClick={() =>
              run(() => api.logContact(lead.id, { channel, outcome, note, template, nextFollowUpAt: next ? fromLocalInput(next) : null }), 'Contact logged.') && onClose()
            }
          >
            Log contact
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div role="radiogroup" aria-label="Outcome" className="flex flex-wrap gap-2">
          {OUTCOMES_FOR[channel].map((o) => (
            <button
              key={o}
              role="radio"
              aria-checked={outcome === o}
              onClick={() => {
                setOutcome(o);
                if ((o === 'CALL_BACK' || o === 'NO_ANSWER') && !next) setNext(toLocalInput(new Date(Date.now() + 2 * 3600000)));
              }}
              className={cx(
                'relative rounded-full border px-3 py-1.5 text-sm transition-colors',
                outcome === o ? 'border-teal-700 text-teal-900' : 'border-slate-200 text-slate-600 hover:border-slate-300',
              )}
            >
              {outcome === o && <motion.span layoutId="outcome-pill" className="absolute inset-0 rounded-full bg-teal-50" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
              <span className="relative">{OUTCOME_LABEL[o]}</span>
            </button>
          ))}
        </div>
        <Field label="Note">{(id) => <Textarea id={id} rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What was discussed?" />}</Field>
        <Field label="Next follow-up (IST)" hint="Optional. Shows up on Follow-ups and the dashboard.">
          {(id) => <Input id={id} type="datetime-local" value={next} onChange={(e) => setNext(e.target.value)} />}
        </Field>
        {outcome === 'NOT_INTERESTED' && <p className="text-xs text-amber-800">Tip: if they’re definitely not buying, mark the lead as Lost with a reason.</p>}
      </div>
    </Modal>
  );
}

// ---------------- WhatsApp templates ----------------

export function WhatsAppTemplateDialog({ api, lead, onClose }: { api: Api; lead: LeadView; onClose: () => void }) {
  const vars = api.templateVars(lead.id);
  const [tplId, setTplId] = useState(WHATSAPP_TEMPLATES[0].id);
  const tpl = WHATSAPP_TEMPLATES.find((t) => t.id === tplId)!;
  const [text, setText] = useState(renderTemplate(tpl.body, vars));
  const [sent, setSent] = useState(false);
  const phone = toE164Digits(lead.phone);

  if (sent) return <ContactOutcomeDialog api={api} lead={lead} channel="WHATSAPP" template={tpl.name} onClose={onClose} />;

  return (
    <Modal
      open
      wide
      onClose={onClose}
      title="Send a WhatsApp template"
      description={`To ${lead.name} (${lead.phone}). Opens WhatsApp with the message filled in; you press send there.`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <a
            href={`https://wa.me/${phone}?text=${encodeURIComponent(text)}`}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setSent(true)}
            className="inline-flex h-9 items-center gap-1.5 rounded-md bg-[#1f9d55] px-3.5 text-sm font-medium text-white transition-transform hover:bg-[#188046] active:scale-[0.97]"
          >
            Open in WhatsApp
          </a>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-[12rem_1fr]">
        <ul className="flex gap-2 overflow-x-auto sm:flex-col">
          {WHATSAPP_TEMPLATES.map((t) => (
            <li key={t.id}>
              <button
                onClick={() => {
                  setTplId(t.id);
                  setText(renderTemplate(t.body, vars));
                }}
                className={cx('relative w-full whitespace-nowrap rounded-md px-3 py-2 text-left text-sm', tplId === t.id ? 'text-teal-900' : 'text-slate-600 hover:bg-slate-50')}
              >
                {tplId === t.id && <motion.span layoutId="tpl-pill" className="absolute inset-0 rounded-md bg-teal-50" />}
                <span className="relative">{t.name}</span>
              </button>
            </li>
          ))}
        </ul>
        <div>
          <div className="rounded-xl bg-[#e7f7ee] p-3">
            <motion.div key={tplId} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="ml-auto max-w-[90%] rounded-lg rounded-tr-none bg-white p-3 text-sm text-slate-800 shadow-sm">
              <Textarea aria-label="Message" rows={5} value={text} onChange={(e) => setText(e.target.value)} className="border-0 p-0 focus:ring-0" />
            </motion.div>
          </div>
          <p className="mt-2 text-xs text-slate-500">Placeholders filled: name, your name, project, location. You can edit before sending.</p>
        </div>
      </div>
    </Modal>
  );
}

// ---------------- capture ----------------

const toRupees = (lakhs: string) => (lakhs ? Math.round(Number(lakhs) * 1e5) : null);

export function LeadCaptureDialog({ api, onClose, onCreated }: { api: Api; onClose: () => void; onCreated: (id: string) => void }) {
  const run = useAction();
  const me = api.me();
  const [f, setF] = useState({ name: '', phone: '', email: '', source: (me.role === 'EMPLOYEE' ? 'WALK_IN' : 'WALK_IN') as LeadSource, projectId: '', propertyType: '' as PropertyType | '', min: '', max: '', location: '', note: '' });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const save = () => {
    const input: LeadInput = {
      name: f.name,
      phone: f.phone,
      email: f.email,
      source: f.source,
      projectId: f.projectId || null,
      requirement: { propertyType: f.propertyType || null, budgetMin: toRupees(f.min), budgetMax: toRupees(f.max), location: f.location },
      note: f.note,
    };
    const r = run(() => api.createLead(input));
    if (!r) return;
    onCreated(r.lead.id);
  };
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title="Add a lead"
      description={
        me.role === 'EMPLOYEE'
          ? 'For walk-ins and calls you take yourself. The lead is assigned to you.'
          : me.role === 'ZONE_ADMIN'
            ? 'Assignment rules for your zone apply; otherwise it goes to your zone pool.'
            : 'Assignment rules decide who gets it. If the phone or email already exists, it’s recorded as a re-enquiry.'
      }
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={save} disabled={!f.name.trim() || !f.phone.trim()}>
            Add lead
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" required>{(id) => <Input id={id} value={f.name} onChange={set('name')} autoFocus />}</Field>
        <Field label="Mobile" required>{(id) => <Input id={id} value={f.phone} onChange={set('phone')} inputMode="tel" placeholder="98450 12345" />}</Field>
        <Field label="Email">{(id) => <Input id={id} type="email" value={f.email} onChange={set('email')} />}</Field>
        <Field label="Source" required>
          {(id) => (
            <Select id={id} value={f.source} onChange={set('source')}>
              {SOURCES.map((s) => (
                <option key={s} value={s}>
                  {SOURCE_LABEL[s]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Project">
          {(id) => (
            <Select id={id} value={f.projectId} onChange={set('projectId')}>
              <option value="">Not specified</option>
              {api.projects().map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} — {p.location}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Property type">
          {(id) => (
            <Select id={id} value={f.propertyType} onChange={set('propertyType')}>
              <option value="">Any</option>
              {(Object.keys(PROPERTY_TYPE_LABEL) as PropertyType[]).map((t) => (
                <option key={t} value={t}>
                  {PROPERTY_TYPE_LABEL[t]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Budget from (₹ lakh)">{(id) => <Input id={id} type="number" min={0} value={f.min} onChange={set('min')} />}</Field>
        <Field label="Budget up to (₹ lakh)">{(id) => <Input id={id} type="number" min={0} value={f.max} onChange={set('max')} />}</Field>
        <div className="sm:col-span-2">
          <Field label="Preferred location">{(id) => <Input id={id} value={f.location} onChange={set('location')} placeholder="e.g. Whitefield" />}</Field>
        </div>
        <div className="sm:col-span-2">
          <Field label="Note">{(id) => <Textarea id={id} rows={2} value={f.note} onChange={set('note')} />}</Field>
        </div>
      </div>
    </Modal>
  );
}

// ---------------- status change with reason ----------------

export function LeadReasonDialog({ from, to, onConfirm, onClose }: { from: LeadStatus; to: LeadStatus; onConfirm: (reason: string) => boolean; onClose: () => void }) {
  const lost = to === 'LOST';
  const [preset, setPreset] = useState(lost ? LOST_REASONS[0] : '');
  const [extra, setExtra] = useState('');
  const reason = lost ? [preset, extra.trim()].filter(Boolean).join(' — ') : extra.trim();
  return (
    <Modal
      open
      onClose={onClose}
      title={lost ? 'Mark lead as lost' : from === 'LOST' ? 'Re-open lead' : `Move to ${LEAD_STATUS_LABEL[to]}`}
      description={lost ? 'The reason feeds the lost-reasons report.' : 'Say why it’s being re-opened.'}
      footer={
        <>
          <Button onClick={onClose}>Back</Button>
          <Button variant={lost ? 'danger' : 'primary'} disabled={!reason} onClick={() => onConfirm(reason) && onClose()}>
            {lost ? 'Mark lost' : 'Re-open'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {lost && (
          <div className="flex flex-wrap gap-2">
            {LOST_REASONS.map((r) => (
              <button key={r} onClick={() => setPreset(r)} className={cx('rounded-full border px-3 py-1 text-sm transition-colors', preset === r ? 'border-red-300 bg-red-50 text-red-800' : 'border-slate-200 text-slate-600 hover:border-slate-300')}>
                {r}
              </button>
            ))}
          </div>
        )}
        <Field label={lost ? 'Details (optional)' : 'Reason'} required={!lost}>
          {(id) => <Textarea id={id} rows={2} value={extra} onChange={(e) => setExtra(e.target.value)} />}
        </Field>
      </div>
    </Modal>
  );
}

// ---------------- assign ----------------

export function AssignLeadDialog({ api, lead, onClose }: { api: Api; lead: LeadView; onClose: () => void }) {
  const run = useAction();
  const me = api.me();
  const options = api.assignableLeadEmployees(lead.id);
  const [target, setTarget] = useState(options[0]?.id ?? '');
  const [reason, setReason] = useState('');
  const reassign = !!lead.assigneeId;
  const [poolZone, setPoolZone] = useState(lead.zoneId ?? me.zoneId ?? api.zones()[0]?.id ?? '');
  const openLeads = (uid: string) => api.listLeads({ assigneeId: uid }).filter((l) => l.status !== 'LOST').length;
  return (
    <Modal
      open
      onClose={onClose}
      title={reassign ? 'Reassign lead' : 'Assign lead'}
      description={reassign ? `${api.userName(lead.assigneeId)} loses access as soon as you confirm. The new owner sees the full timeline.` : 'Pick who will work this lead.'}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          {lead.assigneeId && (
            <Button disabled={!reason.trim()} onClick={() => run(() => api.moveLeadToPool(lead.id, poolZone, reason, lead.version), 'Moved to zone pool.') && onClose()}>
              Move to pool
            </Button>
          )}
          <Button variant="primary" disabled={!target || (reassign && !reason.trim())} onClick={() => run(() => api.assignLead(lead.id, target, reason, lead.version), `Assigned to ${api.userName(target)}.`) && onClose()}>
            {reassign ? 'Reassign' : 'Assign'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Employee" required>
          {(id) => (
            <Select id={id} value={target} onChange={(e) => setTarget(e.target.value)}>
              {options.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.fullName} — {api.zoneName(u.zoneId)} ({openLeads(u.id)} open leads)
                </option>
              ))}
            </Select>
          )}
        </Field>
        {me.role === 'SUPER_ADMIN' && lead.assigneeId && (
          <Field label="Zone pool (for “Move to pool”)">
            {(id) => (
              <Select id={id} value={poolZone} onChange={(e) => setPoolZone(e.target.value)}>
                {api.zones().map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}
        <Field label="Reason" required={reassign}>
          {(id) => <Textarea id={id} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />}
        </Field>
      </div>
    </Modal>
  );
}
