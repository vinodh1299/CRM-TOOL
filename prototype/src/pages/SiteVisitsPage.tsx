import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, MapPin } from 'lucide-react';
import { useApi } from '../mock/store';
import { Card, CardHeader, Empty, Field, Input, PageHeader, Tabs, cx, tableCls, useAction } from '../components/ui';
import { VisitRow } from '../components/visits';
import { fadeSwap } from '../components/motion';

type Tab = 'upcoming' | 'past';

export function SiteVisitsPage() {
  const api = useApi()!;
  const me = api.me();
  const [tab, setTab] = useState<Tab>('upcoming');
  const visits = api.listVisits({ when: tab });
  const today = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'full' }).format(new Date());

  // group by IST day
  const groups = new Map<string, typeof visits>();
  for (const v of visits) {
    const key = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'full' }).format(new Date(v.scheduledAt));
    groups.set(key, [...(groups.get(key) ?? []), v]);
  }

  return (
    <div>
      <PageHeader
        title="Site visits"
        sub={
          me.role === 'EMPLOYEE'
            ? 'Your visits. Check in at the site so the visit counts as verified.'
            : me.role === 'ZONE_ADMIN'
              ? `Visits in ${api.zoneName(me.zoneId)}.`
              : 'Visits across all zones.'
        }
      />
      <div className="grid gap-4 lg:grid-cols-3">
        <div className={cx(me.role === 'EMPLOYEE' ? 'lg:col-span-3' : 'lg:col-span-2')}>
          <Card>
            <div className="px-4 pt-2">
              <Tabs<Tab>
                value={tab}
                onChange={setTab}
                tabs={[
                  { id: 'upcoming', label: 'Upcoming' },
                  { id: 'past', label: 'Past and closed' },
                ]}
              />
            </div>
            <AnimatePresence mode="wait" initial={false}>
              <motion.div key={tab} {...fadeSwap}>
                {visits.length === 0 ? (
                  <Empty title={tab === 'upcoming' ? 'No visits planned' : 'No past visits'}>Schedule visits from a lead’s page.</Empty>
                ) : (
                  <div className="px-4 pb-2">
                    {[...groups.entries()].map(([day, vs]) => (
                      <section key={day} className="border-b border-slate-100 last:border-0">
                        <h3 className={cx('pt-3 text-xs font-semibold uppercase tracking-wide', day === today ? 'text-teal-700' : 'text-slate-400')}>
                          {day === today ? `Today · ${day}` : day}
                        </h3>
                        <div className="divide-y divide-slate-100">
                          {vs.map((v) => (
                            <VisitRow key={v.id} api={api} visit={v} />
                          ))}
                        </div>
                      </section>
                    ))}
                  </div>
                )}
              </motion.div>
            </AnimatePresence>
          </Card>
        </div>
        {me.role !== 'EMPLOYEE' && (
          <div className="space-y-4">
            {me.role === 'SUPER_ADMIN' && <FieldSettingsCard />}
            <Card>
              <CardHeader title="Projects and site locations" sub="Check-ins are compared with these coordinates." />
              <ul className="divide-y divide-slate-100">
                {api.projects().map((p) => (
                  <li key={p.id} className="flex items-start gap-2 px-4 py-2.5 text-sm">
                    <MapPin size={14} className="mt-0.5 text-slate-400" />
                    <span className="flex-1">
                      {p.name}
                      <span className="block text-xs text-slate-500">
                        {p.location} · {api.zoneName(p.zoneId)}
                      </span>
                    </span>
                    <span className="font-mono text-[11px] text-slate-400">
                      {p.lat.toFixed(3)}, {p.lng.toFixed(3)}
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          </div>
        )}
      </div>
      {me.role !== 'EMPLOYEE' && <AttendanceCard />}
    </div>
  );
}

function FieldSettingsCard() {
  const api = useApi()!;
  const run = useAction();
  const s = api.fieldSettings();
  const [radius, setRadius] = useState(String(s.geofenceRadiusM));
  return (
    <Card>
      <CardHeader title="Field settings" />
      <div className="space-y-4 p-4">
        <label className="flex items-start justify-between gap-3 text-sm">
          <span>
            <span className="font-medium text-slate-900">Employees must clock in first</span>
            <span className="block text-xs text-slate-500">Blocks lead work (calls, notes, visits) until they clock in for the day.</span>
          </span>
          <button
            role="switch"
            aria-checked={s.requireClockIn}
            onClick={() => run(() => api.setFieldSettings({ requireClockIn: !s.requireClockIn }), s.requireClockIn ? 'Clock-in no longer required.' : 'Clock-in now required.')}
            className={cx('relative mt-0.5 h-5 w-9 shrink-0 rounded-full transition-colors', s.requireClockIn ? 'bg-teal-600' : 'bg-slate-300')}
          >
            <motion.span layout transition={{ type: 'spring', stiffness: 700, damping: 35 }} className={cx('absolute top-0.5 h-4 w-4 rounded-full bg-white shadow', s.requireClockIn ? 'right-0.5' : 'left-0.5')} />
          </button>
        </label>
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => api.setFieldSettings({ geofenceRadiusM: Number(radius) }), 'Radius saved.');
          }}
        >
          <div className="flex-1">
            <Field label="Check-in radius (metres)" hint="50 to 2,000 m.">
              {(id) => <Input id={id} type="number" min={50} max={2000} value={radius} onChange={(e) => setRadius(e.target.value)} />}
            </Field>
          </div>
          <button type="submit" className="mb-5 grid h-9 w-9 place-items-center rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50" aria-label="Save radius">
            <Check size={16} />
          </button>
        </form>
      </div>
    </Card>
  );
}

function AttendanceCard() {
  const api = useApi()!;
  const report = api.attendanceReport(7);
  const dayFmt = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric' });
  const timeFmt = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' });
  return (
    <Card className="mt-4">
      <CardHeader title="Field attendance, last 7 days" sub="Clock-in time and hours worked. A pin means the clock-in shared a location." />
      <div className="overflow-x-auto">
        <table className={tableCls.table}>
          <thead>
            <tr>
              <th className={tableCls.th}>Employee</th>
              {report.days.map((d) => (
                <th key={d} className={tableCls.th + ' text-center'}>
                  {dayFmt.format(new Date(d + 6 * 3600000))}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {report.rows.map((r) => (
              <tr key={r.user.id}>
                <td className={tableCls.td + ' whitespace-nowrap'}>
                  {r.user.fullName}
                  <div className="text-xs text-slate-500">{api.zoneName(r.user.zoneId)}</div>
                </td>
                {r.cells.map((c, i) => (
                  <td key={i} className={tableCls.td + ' text-center'}>
                    {c ? (
                      <span className={cx('inline-flex flex-col items-center rounded-md px-2 py-1 text-xs', c.open ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-50 text-slate-700')}>
                        <span className="font-medium tabular-nums">
                          {timeFmt.format(new Date(c.firstIn))} {c.located && <MapPin size={10} className="inline" />}
                        </span>
                        <span className="tabular-nums text-slate-500">{c.open ? 'in now' : `${c.hours} h`}</span>
                      </span>
                    ) : (
                      <span className="text-xs text-slate-300">—</span>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
