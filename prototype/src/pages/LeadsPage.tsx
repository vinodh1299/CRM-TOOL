import { useState, type DragEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AnimatePresence, LayoutGroup, motion } from 'framer-motion';
import { Download, KanbanSquare, List, Plus, Search, Zap } from 'lucide-react';
import { LeadExportDialog } from '../components/LeadExportDialog';
import { useApi } from '../mock/store';
import type { Api } from '../mock/backend';
import type { LeadBucket, LeadView } from '../mock/leads';
import { LEAD_BOARD_COLUMNS, LEAD_STATUS_LABEL, LEAD_TRANSITIONS, SOURCE_LABEL, SOURCES, fmtBudget, leadTransitionNeedsReason } from '../mock/leadRules';
import type { LeadSource, LeadStatus } from '../mock/types';
import { Button, Card, Empty, Input, PageHeader, Select, cx, tableCls, useAction, useToast } from '../components/ui';
import { LeadCaptureDialog, LeadContact, LeadReasonDialog, LeadStatusBadge, ReEnquiryBadge, ScoreBadge, ScoreBar, SlaBadge, initials } from '../components/leads';
import { fmtRelative } from '../lib/format';

type View = 'list' | 'board';

export function LeadsPage() {
  const api = useApi()!;
  const me = api.me();
  const run = useAction();
  const toast = useToast();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const view = (params.get('view') as View) || 'board';
  const bucket = (params.get('bucket') as LeadBucket) || 'all';
  const q = params.get('q') ?? '';
  const source = (params.get('source') ?? '') as LeadSource | '';
  const status = (params.get('status') ?? '') as LeadStatus | '';
  const [capturing, setCapturing] = useState(false);
  const [exporting, setExporting] = useState(false);

  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    setParams(next, { replace: true });
  };

  const stats = api.leadStats();
  const leads = api.listLeads({ q, source, status: view === 'list' ? status : '', bucket });

  const buckets: { id: LeadBucket; label: string; count?: number; show: boolean }[] = [
    { id: 'all', label: 'All', show: true },
    { id: 'escalated', label: 'Needs response', count: stats.needsResponse, show: true },
    { id: 'hot', label: 'Hot', count: stats.hot, show: true },
    { id: 'follow_up', label: 'With follow-up', show: true },
    { id: 're_enquired', label: 'Re-enquired', count: stats.reEnquired, show: true },
    { id: 'unassigned', label: me.role === 'SUPER_ADMIN' ? 'Unassigned' : 'Zone pool', count: stats.unassigned, show: me.role !== 'EMPLOYEE' },
  ];

  return (
    <div>
      <PageHeader
        title="Leads"
        sub={
          me.role === 'EMPLOYEE'
            ? 'Enquiries assigned to you. Respond within 15 minutes of a new enquiry.'
            : me.role === 'ZONE_ADMIN'
              ? `Leads in ${api.zoneName(me.zoneId)}, including the zone pool.`
              : 'Every enquiry from portals, ads, the website, walk-ins and referrals.'
        }
        actions={
          <>
            {me.role === 'SUPER_ADMIN' && (
              <Button
                onClick={() => {
                  const r = run(() => api.simulateIncomingLeads(6));
                  if (r) toast({ kind: 'ok', text: `${r.created} new lead(s) and ${r.reEnquiries} re-enquir${r.reEnquiries === 1 ? 'y' : 'ies'} received and routed.` });
                }}
              >
                <Zap size={15} /> Simulate incoming leads
              </Button>
            )}
            <Button onClick={() => setExporting(true)}>
              <Download size={15} /> Export
            </Button>
            <Button variant="primary" onClick={() => setCapturing(true)}>
              <Plus size={16} /> Add lead
            </Button>
          </>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div role="tablist" aria-label="Lead buckets" className="flex flex-wrap gap-1 rounded-lg border border-slate-200 bg-white p-1">
          {buckets
            .filter((b) => b.show)
            .map((b) => (
              <button
                key={b.id}
                role="tab"
                aria-selected={bucket === b.id}
                onClick={() => set('bucket', b.id === 'all' ? '' : b.id)}
                className={cx('relative rounded-md px-3 py-1.5 text-sm font-medium transition-colors', bucket === b.id ? 'text-white' : 'text-slate-600 hover:text-slate-900')}
              >
                {bucket === b.id && <motion.span layoutId="lead-bucket" className="absolute inset-0 rounded-md bg-teal-700" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
                <span className="relative">
                  {b.label}
                  {b.count !== undefined && b.count > 0 && (
                    <span className={cx('ml-1.5 rounded-full px-1.5 text-[11px] tabular-nums', bucket === b.id ? 'bg-white/20' : b.id === 'escalated' ? 'bg-red-100 text-red-700' : 'bg-slate-100')}>{b.count}</span>
                  )}
                </span>
              </button>
            ))}
        </div>
        <div className="ml-auto flex rounded-lg border border-slate-200 bg-white p-1" role="radiogroup" aria-label="View">
          {(
            [
              ['board', 'Board', KanbanSquare],
              ['list', 'List', List],
            ] as const
          ).map(([id, label, Icon]) => (
            <button key={id} role="radio" aria-checked={view === id} onClick={() => set('view', id === 'board' ? '' : id)} className={cx('relative flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm', view === id ? 'text-teal-900' : 'text-slate-500')}>
              {view === id && <motion.span layoutId="lead-view" className="absolute inset-0 rounded-md bg-teal-50" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
              <Icon size={15} className="relative" />
              <span className="relative">{label}</span>
            </button>
          ))}
        </div>
      </div>

      <Card className="mb-4">
        <div className="flex flex-wrap gap-2 p-3">
          <div className="relative min-w-[14rem] flex-1">
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <Input value={q} onChange={(e) => set('q', e.target.value)} placeholder="Search name, phone, email, code, campaign" className="pl-9" aria-label="Search leads" />
          </div>
          <Select value={source} onChange={(e) => set('source', e.target.value)} className="w-auto" aria-label="Source">
            <option value="">All sources</option>
            {SOURCES.map((s) => (
              <option key={s} value={s}>
                {SOURCE_LABEL[s]}
              </option>
            ))}
          </Select>
          {view === 'list' && (
            <Select value={status} onChange={(e) => set('status', e.target.value)} className="w-auto" aria-label="Status">
              <option value="">All statuses</option>
              {LEAD_BOARD_COLUMNS.map((s) => (
                <option key={s} value={s}>
                  {LEAD_STATUS_LABEL[s]}
                </option>
              ))}
            </Select>
          )}
        </div>
      </Card>

      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={view} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.2 }}>
          {view === 'board' ? <LeadBoard api={api} leads={leads} /> : <LeadTable api={api} leads={leads} />}
        </motion.div>
      </AnimatePresence>

      {exporting && <LeadExportDialog api={api} onClose={() => setExporting(false)} />}

      {capturing && (
        <LeadCaptureDialog
          api={api}
          onClose={() => setCapturing(false)}
          onCreated={(id) => {
            setCapturing(false);
            navigate(`/leads/${id}`);
          }}
        />
      )}
    </div>
  );
}

// ---------------- list ----------------

function LeadTable({ api, leads }: { api: Api; leads: LeadView[] }) {
  const me = api.me();
  const navigate = useNavigate();
  if (!leads.length) return <Card><Empty title="No leads here">Try another bucket or clear the filters.</Empty></Card>;
  return (
    <Card>
      <div className="hidden overflow-x-auto md:block">
        <table className={tableCls.table}>
          <thead>
            <tr>
              <th className={tableCls.th}>Lead</th>
              <th className={tableCls.th}>Source</th>
              <th className={tableCls.th}>Interest</th>
              {me.role !== 'EMPLOYEE' && <th className={tableCls.th}>Owner</th>}
              <th className={tableCls.th}>Status</th>
              <th className={tableCls.th}>Score</th>
              <th className={tableCls.th}>Response</th>
              <th className={tableCls.th}>Contact</th>
            </tr>
          </thead>
          <tbody>
            {leads.map((l) => (
              <tr key={l.id} className="cursor-pointer transition-colors hover:bg-slate-50" onClick={() => navigate(`/leads/${l.id}`)}>
                <td className={tableCls.td}>
                  <Link to={`/leads/${l.id}`} onClick={(e) => e.stopPropagation()} className="font-medium text-slate-900 hover:underline">
                    {l.name}
                  </Link>
                  <div className="font-mono text-xs text-slate-500">
                    {l.leadCode} · {fmtRelative(l.lastEnquiryAt)}
                  </div>
                  {l.reEnquiryCount > 0 && <div className="mt-1"><ReEnquiryBadge count={l.reEnquiryCount} /></div>}
                </td>
                <td className={tableCls.td}>
                  {SOURCE_LABEL[l.source]}
                  {l.campaign && <div className="text-xs text-slate-500">{l.campaign}</div>}
                </td>
                <td className={tableCls.td}>
                  {api.projectName(l.projectId)}
                  <div className="text-xs text-slate-500">{fmtBudget(l.requirement.budgetMin, l.requirement.budgetMax)}</div>
                </td>
                {me.role !== 'EMPLOYEE' && (
                  <td className={tableCls.td}>
                    {l.assigneeId ? api.userName(l.assigneeId) : <span className="text-amber-700">{l.zoneId ? 'Zone pool' : 'Unassigned'}</span>}
                    <div className="text-xs text-slate-500">{l.zoneId ? api.zoneName(l.zoneId) : 'No zone'}</div>
                  </td>
                )}
                <td className={tableCls.td}>
                  <LeadStatusBadge status={l.status} />
                </td>
                <td className={tableCls.td}>
                  <ScoreBar score={l.score} band={l.band} />
                </td>
                <td className={tableCls.td}>
                  <SlaBadge sla={l.sla} />
                </td>
                <td className={tableCls.td} onClick={(e) => e.stopPropagation()}>
                  <LeadContact api={api} lead={l} size="sm" />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="divide-y divide-slate-100 md:hidden">
        {leads.map((l) => (
          <li key={l.id} className="px-4 py-3">
            <Link to={`/leads/${l.id}`} className="block">
              <div className="flex items-start justify-between gap-2">
                <span className="text-sm font-medium text-slate-900">{l.name}</span>
                <LeadStatusBadge status={l.status} />
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                {SOURCE_LABEL[l.source]} · {api.projectName(l.projectId)} · {fmtRelative(l.lastEnquiryAt)}
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <ScoreBadge score={l.score} band={l.band} />
                <SlaBadge sla={l.sla} />
                <ReEnquiryBadge count={l.reEnquiryCount} />
              </div>
            </Link>
            <div className="mt-2">
              <LeadContact api={api} lead={l} />
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

// ---------------- board ----------------

function LeadBoard({ api, leads }: { api: Api; leads: LeadView[] }) {
  const run = useAction();
  const [dragging, setDragging] = useState<LeadView | null>(null);
  const [over, setOver] = useState<LeadStatus | null>(null);
  const [pending, setPending] = useState<{ lead: LeadView; to: LeadStatus } | null>(null);

  const navigate = useNavigate();
  const move = (lead: LeadView, to: LeadStatus) => {
    if (lead.status === to) return;
    if (to === 'CONVERTED') {
      navigate(`/leads/${lead.id}?convert=1`);
      return;
    }
    if (!LEAD_TRANSITIONS[lead.status].includes(to)) {
      run(() => api.changeLeadStatus(lead.id, to, '', lead.version));
      return;
    }
    if (leadTransitionNeedsReason(lead.status, to)) setPending({ lead, to });
    else run(() => api.changeLeadStatus(lead.id, to, '', lead.version), `${lead.name} → ${LEAD_STATUS_LABEL[to]}`);
  };

  const convertible = (l: LeadView) => api.me().role !== 'EMPLOYEE' && ['QUALIFIED', 'VISIT_DONE', 'NEGOTIATION'].includes(l.status);
  const allowed = (to: LeadStatus) => !!dragging && (dragging.status === to || LEAD_TRANSITIONS[dragging.status].includes(to) || (to === 'CONVERTED' && convertible(dragging)));

  return (
    <LayoutGroup>
      <div className="-mx-4 overflow-x-auto px-4 pb-4 sm:-mx-6 sm:px-6">
        <div className="flex min-w-max gap-3">
          {LEAD_BOARD_COLUMNS.map((col) => {
            const items = leads.filter((l) => l.status === col);
            const isTarget = dragging && over === col;
            const canDrop = allowed(col);
            return (
              <section
                key={col}
                aria-label={`${LEAD_STATUS_LABEL[col]}: ${items.length} leads`}
                onDragOver={(e: DragEvent) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = canDrop ? 'move' : 'none';
                  setOver(col);
                }}
                onDragLeave={() => setOver((o) => (o === col ? null : o))}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragging) move(dragging, col);
                  setDragging(null);
                  setOver(null);
                }}
                className={cx(
                  'flex w-72 shrink-0 flex-col rounded-xl border bg-slate-100/70 transition-[background-color,border-color,opacity] duration-200',
                  isTarget && canDrop ? 'border-teal-500 bg-teal-50' : 'border-transparent',
                  dragging && !canDrop && 'opacity-50',
                )}
              >
                <header className="flex items-center justify-between px-3 py-2.5">
                  <span className="text-sm font-semibold text-slate-700">{LEAD_STATUS_LABEL[col]}</span>
                  <motion.span key={items.length} initial={{ scale: 1.3 }} animate={{ scale: 1 }} className="rounded-full bg-white px-2 text-xs font-medium tabular-nums text-slate-600 shadow-sm">
                    {items.length}
                  </motion.span>
                </header>
                <div className="flex min-h-24 flex-col gap-2 px-2 pb-2">
                  <AnimatePresence initial={false}>
                    {items.map((l) => (
                      <LeadCard key={l.id} api={api} lead={l} onDragStart={() => setDragging(l)} onDragEnd={() => { setDragging(null); setOver(null); }} onMove={(to) => move(l, to)} />
                    ))}
                  </AnimatePresence>
                  {!items.length && <p className="px-2 py-6 text-center text-xs text-slate-400">Drop a lead here</p>}
                </div>
              </section>
            );
          })}
        </div>
      </div>
      {pending && (
        <LeadReasonDialog
          from={pending.lead.status}
          to={pending.to}
          onClose={() => setPending(null)}
          onConfirm={(reason) => run(() => api.changeLeadStatus(pending.lead.id, pending.to, reason, pending.lead.version), `${pending.lead.name} → ${LEAD_STATUS_LABEL[pending.to]}`) !== undefined}
        />
      )}
    </LayoutGroup>
  );
}

function LeadCard({ api, lead, onDragStart, onDragEnd, onMove }: { api: Api; lead: LeadView; onDragStart: () => void; onDragEnd: () => void; onMove: (to: LeadStatus) => void }) {
  const me = api.me();
  return (
    <motion.article
      layout
      layoutId={`lead-card-${lead.id}`}
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.96 }}
      transition={{ type: 'spring', stiffness: 500, damping: 40 }}
      whileHover={{ y: -2 }}
      className="group relative rounded-lg border border-slate-200 bg-white p-3 shadow-sm transition-shadow hover:shadow-md"
    >
      <div
        draggable
        onDragStart={(e) => {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', lead.id);
          onDragStart();
        }}
        onDragEnd={onDragEnd}
        className="cursor-grab active:cursor-grabbing"
      >
        <div className="flex items-start justify-between gap-2">
          <Link to={`/leads/${lead.id}`} className="text-sm font-medium text-slate-900 hover:underline">
            {lead.name}
          </Link>
          <ScoreBadge score={lead.score} band={lead.band} compact />
        </div>
        <p className="mt-0.5 truncate text-xs text-slate-500">
          {api.projectName(lead.projectId)} · {fmtBudget(lead.requirement.budgetMin, lead.requirement.budgetMax)}
        </p>
        <p className="mt-0.5 text-xs text-slate-400">
          {SOURCE_LABEL[lead.source]} · {fmtRelative(lead.lastEnquiryAt)}
        </p>
        <div className="mt-2 flex flex-wrap gap-1">
          <SlaBadge sla={lead.sla} />
          <ReEnquiryBadge count={lead.reEnquiryCount} />
        </div>
      </div>
      <div className="mt-2 flex items-center justify-between gap-2 border-t border-slate-100 pt-2">
        <LeadContact api={api} lead={lead} size="sm" />
        <div className="flex items-center gap-1.5">
          {me.role !== 'EMPLOYEE' && (
            <span
              title={lead.assigneeId ? api.userName(lead.assigneeId) : 'Unassigned'}
              className={cx('grid h-6 w-6 place-items-center rounded-full text-[10px] font-semibold', lead.assigneeId ? 'bg-teal-100 text-teal-800' : 'bg-amber-100 text-amber-800')}
            >
              {lead.assigneeId ? initials(api.userName(lead.assigneeId)) : '?'}
            </span>
          )}
          {LEAD_TRANSITIONS[lead.status].length > 0 && (
            <select
              aria-label={`Move ${lead.name}`}
              value=""
              onChange={(e) => e.target.value && onMove(e.target.value as LeadStatus)}
              className="h-6 rounded border border-slate-200 bg-white px-1 text-[11px] text-slate-600"
            >
              <option value="">Move…</option>
              {LEAD_TRANSITIONS[lead.status].map((s) => (
                <option key={s} value={s}>
                  {LEAD_STATUS_LABEL[s]}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>
    </motion.article>
  );
}
