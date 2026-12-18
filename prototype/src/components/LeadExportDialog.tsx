import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CalendarRange, Download, FileSpreadsheet, Infinity as AllTime } from 'lucide-react';
import type { Api } from '../mock/backend';
import type { ExportStatusFilter, LeadExportOptions } from '../mock/leadExport';
import { AppError } from '../mock/errors';
import { downloadXlsx } from '../lib/xlsx';
import { fmtDate, fmtDateTime } from '../lib/format';
import { Button, Field, Input, Modal, Select, cx, useToast } from './ui';

type Mode = 'all' | 'range';

/** Today as YYYY-MM-DD in India time. */
function istToday(offsetDays = 0) {
  return new Date(Date.now() + offsetDays * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

function presets() {
  const today = istToday();
  const [y, m] = today.split('-').map(Number);
  const pad = (n: number) => String(n).padStart(2, '0');
  const monthStart = `${y}-${pad(m)}-01`;
  const prevY = m === 1 ? y - 1 : y;
  const prevM = m === 1 ? 12 : m - 1;
  const prevEnd = new Date(Date.UTC(y, m - 1, 0)).toISOString().slice(0, 10);
  const threeBack = new Date(Date.UTC(y, m - 4, Number(today.slice(8)) + 1));
  return [
    { label: 'Last 7 days', from: istToday(-6), to: today },
    { label: 'Last 30 days', from: istToday(-29), to: today },
    { label: 'This month', from: monthStart, to: today },
    { label: 'Last month', from: `${prevY}-${pad(prevM)}-01`, to: prevEnd },
    { label: 'Last 3 months', from: threeBack.toISOString().slice(0, 10), to: today },
  ];
}

const STATUS_OPTIONS: { id: ExportStatusFilter; label: string }[] = [
  { id: 'all', label: 'All statuses' },
  { id: 'open', label: 'Open leads only' },
  { id: 'converted', label: 'Converted only' },
  { id: 'lost', label: 'Lost only' },
];

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export function LeadExportDialog({ api, onClose }: { api: Api; onClose: () => void }) {
  const me = api.me();
  const toast = useToast();
  const owners = api.leadExportOwners();
  const isEmployee = me.role === 'EMPLOYEE';
  const [mode, setMode] = useState<Mode>('all');
  const [from, setFrom] = useState(istToday(-29));
  const [to, setTo] = useState(istToday());
  const [assigneeId, setAssigneeId] = useState('');
  const [status, setStatus] = useState<ExportStatusFilter>('all');
  const quick = useMemo(presets, []);

  const opts: LeadExportOptions = {
    ...(mode === 'range' ? { from, to } : {}),
    ...(assigneeId ? { assigneeId } : {}),
    status,
  };

  let preview: { count: number } | null = null;
  let error = '';
  if (mode === 'range' && (!from || !to)) error = 'Pick both a From and a To date.';
  else {
    try {
      preview = api.exportLeads(opts, { dryRun: true });
    } catch (e) {
      error = e instanceof AppError ? e.message : String(e);
    }
  }

  const ownerLabel = isEmployee ? me.fullName : assigneeId ? (owners.find((o) => o.id === assigneeId)?.name ?? '') : me.role === 'ZONE_ADMIN' ? `Everyone in ${api.zoneName(me.zoneId)}` : 'Everyone';
  const rangeLabel = mode === 'all' ? 'All time' : `${fmtDate(`${from}T12:00:00+05:30`)} to ${fmtDate(`${to}T12:00:00+05:30`)}`;

  const download = () => {
    try {
      const r = api.exportLeads(opts);
      const who = isEmployee ? slug(me.fullName) : assigneeId ? slug(ownerLabel) : me.role === 'ZONE_ADMIN' ? slug(api.zoneName(me.zoneId)) : 'all';
      const when = mode === 'all' ? `all-time_${istToday()}` : `${from}_to_${to}`;
      downloadXlsx(`leads_${who}_${when}.xlsx`, [
        { name: 'Leads', columns: r.columns, rows: r.rows },
        {
          name: 'About this export',
          table: false,
          columns: [
            { header: 'Lead export', width: 22 },
            { header: '', width: 48 },
          ],
          rows: [
            [],
            ['Exported by', r.exportedBy],
            ['Exported at', fmtDateTime(r.exportedAt) + ' IST'],
            ['Enquiry dates', rangeLabel],
            ['Leads of', ownerLabel],
            ['Status', STATUS_OPTIONS.find((s) => s.id === status)!.label],
            ['Number of leads', r.count],
            [],
            ['Note', 'Dates and times are India time (IST). The export only includes leads you can see in the app.'],
          ],
        },
      ]);
      toast({ kind: 'ok', text: `Downloaded ${r.count} lead${r.count === 1 ? '' : 's'} as Excel.` });
      onClose();
    } catch (e) {
      toast({ kind: 'err', text: e instanceof AppError ? e.message : String(e) });
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Export leads to Excel"
      description={isEmployee ? 'Download the leads assigned to you as an .xlsx file.' : 'Download leads as an .xlsx file. The file only includes leads you can see.'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" disabled={!!error || !preview?.count} onClick={download}>
            <Download size={15} /> Download Excel
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <div>
          <div className="mb-1.5 text-[13px] font-medium text-slate-700">Which leads</div>
          <div role="radiogroup" aria-label="Date range" className="grid grid-cols-2 gap-2">
            {(
              [
                { id: 'all', label: 'All leads', sub: 'Everything, from the first enquiry', icon: AllTime },
                { id: 'range', label: 'Date range', sub: 'From one date to another', icon: CalendarRange },
              ] as const
            ).map((o) => (
              <button
                key={o.id}
                type="button"
                role="radio"
                aria-checked={mode === o.id}
                onClick={() => setMode(o.id)}
                className={cx(
                  'relative flex items-start gap-2.5 rounded-lg border p-3 text-left transition-colors',
                  mode === o.id ? 'border-teal-600 bg-teal-50/60 ring-1 ring-teal-600' : 'border-slate-200 hover:bg-slate-50',
                )}
              >
                <o.icon size={18} className={mode === o.id ? 'mt-0.5 text-teal-700' : 'mt-0.5 text-slate-400'} />
                <span>
                  <span className="block text-sm font-medium text-slate-900">{o.label}</span>
                  <span className="block text-xs text-slate-500">{o.sub}</span>
                </span>
              </button>
            ))}
          </div>
        </div>

        <AnimatePresence initial={false}>
          {mode === 'range' && (
            <motion.div key="range" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2 }} className="overflow-hidden">
              <div className="space-y-3 pb-1">
                <div className="grid grid-cols-2 gap-3">
                  <Field label="From date">{(id) => <Input id={id} type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />}</Field>
                  <Field label="To date">{(id) => <Input id={id} type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />}</Field>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {quick.map((p) => {
                    const active = p.from === from && p.to === to;
                    return (
                      <button
                        key={p.label}
                        type="button"
                        onClick={() => {
                          setFrom(p.from);
                          setTo(p.to);
                        }}
                        className={cx('rounded-full border px-2.5 py-1 text-xs transition-colors', active ? 'border-teal-600 bg-teal-700 text-white' : 'border-slate-300 text-slate-700 hover:bg-slate-50')}
                      >
                        {p.label}
                      </button>
                    );
                  })}
                </div>
                <p className="text-xs text-slate-500">Uses the date the lead first came in (enquiry date), in India time. Both dates are included.</p>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <div className="grid gap-3 sm:grid-cols-2">
          {isEmployee ? (
            <div className="space-y-1">
              <div className="text-[13px] font-medium text-slate-700">Leads of</div>
              <div className="flex h-9 items-center rounded-md border border-slate-200 bg-slate-50 px-3 text-sm text-slate-700">{me.fullName} (you)</div>
            </div>
          ) : (
            <Field label="Leads of">
              {(id) => (
                <Select id={id} value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)}>
                  <option value="">{me.role === 'ZONE_ADMIN' ? `Everyone in ${api.zoneName(me.zoneId)}` : 'Everyone'}</option>
                  {owners.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name} ({o.count})
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          )}
          <Field label="Status">
            {(id) => (
              <Select id={id} value={status} onChange={(e) => setStatus(e.target.value as ExportStatusFilter)}>
                {STATUS_OPTIONS.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>

        <div aria-live="polite" className={cx('flex items-center gap-3 rounded-lg border p-3', error ? 'border-red-200 bg-red-50' : 'border-slate-200 bg-slate-50')}>
          <FileSpreadsheet size={22} className={error ? 'text-red-500' : 'text-emerald-600'} />
          {error ? (
            <p className="text-sm text-red-700">{error}</p>
          ) : (
            <div>
              <p className="text-sm font-medium text-slate-900">
                <motion.span key={preview?.count} initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} className="inline-block tabular-nums">
                  {preview?.count ?? 0}
                </motion.span>{' '}
                lead{preview?.count === 1 ? '' : 's'} will be exported
              </p>
              <p className="text-xs text-slate-500">
                {rangeLabel} · {ownerLabel} · 24 columns, plus a sheet describing the export
              </p>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
