import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { IndianRupee, Trophy } from 'lucide-react';
import { useApi } from '../mock/store';
import type { LeadReport } from '../mock/reports';
import { SOURCE_LABEL, fmtINR } from '../mock/leadRules';
import type { LeadSource } from '../mock/types';
import { Button, Card, CardHeader, Empty, Field, Input, Modal, PageHeader, Stat, cx, tableCls, useAction } from '../components/ui';

const RANGES = [
  { id: 30, label: '30 days' },
  { id: 90, label: '90 days' },
  { id: 0, label: 'All time' },
] as const;
type RangeId = (typeof RANGES)[number]['id'];

const EASE = [0.16, 1, 0.3, 1] as const;
const PAID: LeadSource[] = ['FACEBOOK_ADS', 'GOOGLE_ADS', 'PORTAL_99ACRES', 'PORTAL_MAGICBRICKS', 'PORTAL_HOUSING', 'WEBSITE', 'CHANNEL_PARTNER', 'REFERRAL', 'WALK_IN'];

export function ReportsPage() {
  const api = useApi()!;
  const me = api.me();
  const [range, setRange] = useState<RangeId>(90);
  const [spendOpen, setSpendOpen] = useState(false);
  const report = api.leadReport(range || null);

  return (
    <div>
      <PageHeader
        title="Lead reports"
        sub={me.role === 'EMPLOYEE' ? 'Your own leads.' : me.role === 'ZONE_ADMIN' ? `Leads in ${api.zoneName(me.zoneId)}.` : 'All zones. Leads are counted by the date they first enquired.'}
        actions={
          <>
            <div role="radiogroup" aria-label="Date range" className="flex rounded-lg border border-slate-200 bg-white p-1">
              {RANGES.map((r) => (
                <button key={r.id} role="radio" aria-checked={range === r.id} onClick={() => setRange(r.id)} className={cx('relative rounded-md px-3 py-1.5 text-sm', range === r.id ? 'text-white' : 'text-slate-600')}>
                  {range === r.id && <motion.span layoutId="report-range" className="absolute inset-0 rounded-md bg-teal-700" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
                  <span className="relative">{r.label}</span>
                </button>
              ))}
            </div>
            {me.role === 'SUPER_ADMIN' && (
              <Button onClick={() => setSpendOpen(true)}>
                <IndianRupee size={15} /> Marketing spend
              </Button>
            )}
          </>
        }
      />

      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={range} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.22 }}>
          {report.totals.leads === 0 ? (
            <Card>
              <Empty title={`No leads in ${report.rangeLabel.toLowerCase()}`}>Try a longer range.</Empty>
            </Card>
          ) : (
            <Body report={report} showSpend={me.role === 'SUPER_ADMIN'} showTeam={me.role !== 'EMPLOYEE'} />
          )}
        </motion.div>
      </AnimatePresence>

      {spendOpen && <SpendDialog onClose={() => setSpendOpen(false)} />}
    </div>
  );
}

function Body({ report, showSpend, showTeam }: { report: LeadReport; showSpend: boolean; showTeam: boolean }) {
  const r = report;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Stat label="Leads" value={r.totals.leads} />
        <Stat label="Converted" value={r.totals.converted} />
        <Stat label="Conversion rate" value={`${r.totals.conversionRate}%`} />
        <Stat label="Median first response" value={r.response.medianMin === null ? '—' : fmtMinutes(r.response.medianMin)} />
        <Stat label="Answered within 15 min" value={`${r.response.withinTargetRate}%`} tone={r.response.withinTargetRate < 50 ? 'warn' : undefined} />
        <Stat label="Visits verified on site" value={`${r.visits.verifiedRate}%`} />
      </div>

      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader title="Conversion funnel" sub="How far each lead has got. Percent is of all enquiries; the small figure is the step from the stage above." />
          <ol className="space-y-2.5 p-4" aria-label={`Funnel: ${r.funnel.map((f) => `${f.label} ${f.count}`).join(', ')}`}>
            {r.funnel.map((f, i) => (
              <li key={f.status} className="grid grid-cols-[8rem_1fr_5.5rem] items-center gap-3 text-sm">
                <span className="truncate text-slate-600">{f.label}</span>
                <div className="relative h-7 overflow-hidden rounded-md bg-slate-100">
                  <motion.div
                    className="absolute inset-y-0 left-0 origin-left rounded-md bg-gradient-to-r from-teal-600 to-teal-500"
                    style={{ width: `${Math.max(f.pctOfTop, 1.5)}%`, opacity: 1 - i * 0.08 }}
                    initial={{ scaleX: 0 }}
                    animate={{ scaleX: 1 }}
                    transition={{ duration: 0.8, delay: i * 0.07, ease: EASE }}
                  />
                  <span className="relative z-10 flex h-full items-center px-2 text-xs font-semibold tabular-nums text-white mix-blend-normal" style={{ color: f.pctOfTop > 12 ? 'white' : '#0f172a' }}>
                    {f.count}
                  </span>
                </div>
                <span className="text-right tabular-nums">
                  <span className="font-medium text-slate-900">{f.pctOfTop}%</span>
                  {i > 0 && <span className="ml-1 text-xs text-slate-400">↓{f.pctOfPrev}%</span>}
                </span>
              </li>
            ))}
          </ol>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader title="First response time" sub="From enquiry to the first call or message." />
          <ResponseBars buckets={r.response.buckets} />
        </Card>
      </div>

      <Card>
        <CardHeader title="By lead source" sub={showSpend ? `Spend covers ${r.spendMonths.join(', ')}. Cost per conversion appears once a source has a conversion.` : undefined} />
        <div className="overflow-x-auto">
          <table className={tableCls.table}>
            <thead>
              <tr>
                <th className={tableCls.th}>Source</th>
                <th className={tableCls.th + ' text-right'}>Leads</th>
                <th className={tableCls.th + ' text-right'}>Contacted</th>
                <th className={tableCls.th + ' text-right'}>Visits done</th>
                <th className={tableCls.th + ' text-right'}>Converted</th>
                <th className={tableCls.th}>Conversion</th>
                {showSpend && (
                  <>
                    <th className={tableCls.th + ' text-right'}>Spend</th>
                    <th className={tableCls.th + ' text-right'}>Per lead</th>
                    <th className={tableCls.th + ' text-right'}>Per conversion</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {[...r.bySource].sort((a, b) => b.leads - a.leads).map((s) => (
                <tr key={s.source}>
                  <td className={tableCls.td + ' font-medium text-slate-900'}>{SOURCE_LABEL[s.source]}</td>
                  <td className={tableCls.td + ' text-right tabular-nums'}>{s.leads}</td>
                  <td className={tableCls.td + ' text-right tabular-nums'}>{s.contacted}</td>
                  <td className={tableCls.td + ' text-right tabular-nums'}>{s.visits}</td>
                  <td className={tableCls.td + ' text-right tabular-nums'}>{s.converted}</td>
                  <td className={tableCls.td}>
                    <div className="flex items-center gap-2">
                      <div className="h-1.5 w-20 overflow-hidden rounded-full bg-slate-100">
                        <motion.div className="h-full origin-left rounded-full bg-emerald-500" style={{ width: `${s.conversionRate}%` }} initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: 0.7, ease: EASE }} />
                      </div>
                      <span className="text-xs tabular-nums text-slate-600">{s.conversionRate}%</span>
                    </div>
                  </td>
                  {showSpend && (
                    <>
                      <td className={tableCls.td + ' text-right tabular-nums'}>{s.spend ? fmtINR(s.spend) : '—'}</td>
                      <td className={tableCls.td + ' text-right tabular-nums'}>{s.costPerLead ? fmtINR(s.costPerLead) : '—'}</td>
                      <td className={tableCls.td + ' text-right tabular-nums'}>{s.costPerConversion ? fmtINR(s.costPerConversion) : '—'}</td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-5">
        {showTeam && (
          <Card className="lg:col-span-3">
            <CardHeader title="Team leaderboard" sub="Ranked by conversions, then conversion rate." />
            {r.leaderboard.length === 0 ? (
              <Empty title="No assigned leads in this range" />
            ) : (
              <div className="overflow-x-auto">
                <table className={tableCls.table}>
                  <thead>
                    <tr>
                      <th className={tableCls.th}>#</th>
                      <th className={tableCls.th}>Employee</th>
                      <th className={tableCls.th + ' text-right'}>Leads</th>
                      <th className={tableCls.th + ' text-right'}>Contacted</th>
                      <th className={tableCls.th + ' text-right'}>Visits</th>
                      <th className={tableCls.th + ' text-right'}>Converted</th>
                      <th className={tableCls.th + ' text-right'}>Median response</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.leaderboard.map((l, i) => (
                      <tr key={l.user.id}>
                        <td className={tableCls.td}>{i === 0 && l.converted > 0 ? <Trophy size={15} className="text-amber-500" aria-label="Top" /> : i + 1}</td>
                        <td className={tableCls.td + ' font-medium text-slate-900'}>{l.user.fullName}</td>
                        <td className={tableCls.td + ' text-right tabular-nums'}>{l.leads}</td>
                        <td className={tableCls.td + ' text-right tabular-nums'}>{l.contactedRate}%</td>
                        <td className={tableCls.td + ' text-right tabular-nums'}>{l.visitsDone}</td>
                        <td className={tableCls.td + ' text-right tabular-nums'}>
                          {l.converted} <span className="text-xs text-slate-400">({l.conversionRate}%)</span>
                        </td>
                        <td className={tableCls.td + ' text-right tabular-nums'}>{l.medianResponseMin === null ? '—' : fmtMinutes(l.medianResponseMin)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        )}

        <div className={cx('space-y-4', showTeam ? 'lg:col-span-2' : 'lg:col-span-5 grid gap-4 space-y-0 md:grid-cols-2')}>
          <Card>
            <CardHeader title="Why leads were lost" />
            {r.lostReasons.length === 0 ? (
              <Empty title="No lost leads" />
            ) : (
              <ul className="space-y-2.5 p-4">
                {r.lostReasons.map((l, i) => {
                  const max = r.lostReasons[0].count;
                  return (
                    <li key={l.reason} className="text-sm">
                      <div className="mb-1 flex justify-between gap-2">
                        <span className="text-slate-700">{l.reason}</span>
                        <span className="tabular-nums text-slate-900">{l.count}</span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                        <motion.div className="h-full origin-left rounded-full bg-rose-400" style={{ width: `${(l.count / max) * 100}%` }} initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: 0.7, delay: i * 0.06, ease: EASE }} />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
          <Card>
            <CardHeader title="Site visits" />
            <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-b-lg bg-slate-100 text-sm">
              {(
                [
                  ['Scheduled', r.visits.scheduled],
                  ['Completed', r.visits.completed],
                  ['Verified on site', r.visits.verified],
                  ['No-shows', r.visits.noShow],
                ] as const
              ).map(([label, n]) => (
                <div key={label} className="bg-white px-4 py-3">
                  <dt className="text-xs text-slate-500">{label}</dt>
                  <dd className="mt-0.5 text-lg font-semibold tabular-nums text-slate-900">{n}</dd>
                </div>
              ))}
            </dl>
          </Card>
        </div>
      </div>
    </div>
  );
}

function ResponseBars({ buckets }: { buckets: { label: string; count: number }[] }) {
  const max = Math.max(1, ...buckets.map((b) => b.count));
  const color = (i: number) => (i <= 1 ? 'bg-emerald-500' : i === 2 ? 'bg-amber-400' : i <= 4 ? 'bg-orange-500' : 'bg-slate-300');
  return (
    <div className="p-4" role="img" aria-label={`First response time: ${buckets.map((b) => `${b.label} ${b.count}`).join(', ')}`}>
      <div className="flex h-44 items-end gap-2">
        {buckets.map((b, i) => (
          <div key={b.label} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
            <span className="text-xs font-medium tabular-nums text-slate-700">{b.count}</span>
            <motion.div className={cx('w-full origin-bottom rounded-t-md', color(i))} style={{ height: `${(b.count / max) * 100}%`, minHeight: b.count ? 4 : 0 }} initial={{ scaleY: 0 }} animate={{ scaleY: 1 }} transition={{ duration: 0.7, delay: i * 0.06, ease: EASE }} />
          </div>
        ))}
      </div>
      <div className="mt-2 flex gap-2">
        {buckets.map((b) => (
          <span key={b.label} className="flex-1 text-center text-[10px] leading-tight text-slate-500">
            {b.label}
          </span>
        ))}
      </div>
      <p className="mt-3 text-xs text-slate-500">Green is within the 15-minute target.</p>
    </div>
  );
}

function fmtMinutes(m: number) {
  if (m < 60) return `${m} min`;
  const h = m / 60;
  return h < 24 ? `${h.toFixed(1)} h` : `${(h / 24).toFixed(1)} days`;
}

function SpendDialog({ onClose }: { onClose: () => void }) {
  const api = useApi()!;
  const run = useAction();
  const nowIst = new Date(Date.now() + 5.5 * 3600000);
  const [month, setMonth] = useState(`${nowIst.getUTCFullYear()}-${String(nowIst.getUTCMonth() + 1).padStart(2, '0')}`);
  const load = (m: string) => Object.fromEntries(PAID.map((s) => [s, String(api.campaignSpend(m).find((c) => c.source === s)?.amount ?? '')]));
  const [values, setValues] = useState<Record<string, string>>(() => load(month));
  const total = Object.values(values).reduce((a, v) => a + (Number(v) || 0), 0);
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title="Marketing spend"
      description="Enter what was spent per source each month. Reports use it for cost per lead and cost per conversion. Changes are audited."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            onClick={() => run(() => api.setCampaignSpend(month, Object.fromEntries(Object.entries(values).map(([k, v]) => [k, Number(v) || 0]))), 'Spend saved.') && onClose()}
          >
            Save
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Month">
          {(id) => (
            <Input
              id={id}
              type="month"
              value={month}
              onChange={(e) => {
                setMonth(e.target.value);
                setValues(load(e.target.value));
              }}
              className="w-48"
            />
          )}
        </Field>
        <div className="grid gap-3 sm:grid-cols-3">
          {PAID.map((s) => (
            <Field key={s} label={`${SOURCE_LABEL[s]} (₹)`}>
              {(id) => <Input id={id} type="number" min={0} value={values[s]} onChange={(e) => setValues({ ...values, [s]: e.target.value })} placeholder="0" />}
            </Field>
          ))}
        </div>
        <p className="text-sm text-slate-600">
          Total for the month: <b className="tabular-nums">{fmtINR(total)}</b>
        </p>
      </div>
    </Modal>
  );
}
