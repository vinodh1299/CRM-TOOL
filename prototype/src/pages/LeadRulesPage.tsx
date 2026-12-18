import { useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowDown, ArrowUp, FlaskConical, Pencil, Plus, Trash2, Route } from 'lucide-react';
import { useApi } from '../mock/store';
import type { Api } from '../mock/backend';
import type { RoutingResult, RuleInput } from '../mock/leads';
import { SOURCE_LABEL, SOURCES, fmtINR } from '../mock/leadRules';
import type { AssignmentRule, LeadSource, RuleAction } from '../mock/types';
import { Badge, Button, Card, CardHeader, Empty, Field, Input, Modal, PageHeader, Select, cx, useAction } from '../components/ui';
import { fmtDateTime } from '../lib/format';

const ACTION_LABEL: Record<RuleAction['type'], string> = {
  ROUND_ROBIN: 'Round robin',
  PERCENT: 'Percentage split',
  USER: 'Specific person',
  ZONE_POOL: 'Zone pool',
};

export function LeadRulesPage() {
  const api = useApi()!;
  const me = api.me();
  const run = useAction();
  const rules = api.listRules();
  const [editing, setEditing] = useState<AssignmentRule | 'new' | null>(null);
  const [deleting, setDeleting] = useState<AssignmentRule | null>(null);
  const history = api.ruleHistory().slice(0, 12);

  return (
    <div>
      <PageHeader
        title="Lead assignment rules"
        sub="New leads are checked against active rules from top to bottom. The first match decides who gets the lead. No match goes to the Super Admin’s Unassigned list."
        actions={
          <Button variant="primary" onClick={() => setEditing('new')}>
            <Plus size={16} /> New rule
          </Button>
        }
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card>
            <CardHeader title={me.role === 'SUPER_ADMIN' ? 'Rules, in priority order' : `Rules routing into ${api.zoneName(me.zoneId)}`} sub={me.role === 'ZONE_ADMIN' ? 'Only a Super Admin can change priority.' : undefined} />
            {rules.length === 0 ? (
              <Empty title="No rules yet">Every lead will land in the Unassigned list.</Empty>
            ) : (
              <motion.ol layout className="divide-y divide-slate-100">
                <AnimatePresence initial={false}>
                  {rules.map((r, i) => (
                    <motion.li key={r.id} layout initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 12 }} transition={{ type: 'spring', stiffness: 500, damping: 40 }} className={cx('flex flex-wrap items-start gap-3 px-4 py-3', !r.active && 'bg-slate-50/70')}>
                      <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-slate-100 text-xs font-semibold tabular-nums text-slate-600">{i + 1}</span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={cx('text-sm font-medium', r.active ? 'text-slate-900' : 'text-slate-400')}>{r.name}</span>
                          {!r.active && <Badge>inactive</Badge>}
                        </div>
                        <div className="mt-1.5 flex flex-wrap gap-1.5 text-xs">
                          <ConditionChips api={api} rule={r} />
                          <span className="text-slate-400">→</span>
                          <Badge className="bg-teal-50 text-teal-800 ring-teal-200">{actionSummary(api, r.action)}</Badge>
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        <Toggle checked={r.active} label={`${r.active ? 'Deactivate' : 'Activate'} ${r.name}`} onChange={(v) => run(() => api.setRuleActive(r.id, v), v ? 'Rule activated.' : 'Rule deactivated.')} />
                        {me.role === 'SUPER_ADMIN' && (
                          <>
                            <Button size="sm" variant="ghost" aria-label="Move up" disabled={i === 0} onClick={() => run(() => api.moveRule(r.id, -1))}>
                              <ArrowUp size={14} />
                            </Button>
                            <Button size="sm" variant="ghost" aria-label="Move down" disabled={i === rules.length - 1} onClick={() => run(() => api.moveRule(r.id, 1))}>
                              <ArrowDown size={14} />
                            </Button>
                          </>
                        )}
                        <Button size="sm" variant="ghost" aria-label={`Edit ${r.name}`} onClick={() => setEditing(r)}>
                          <Pencil size={14} />
                        </Button>
                        <Button size="sm" variant="ghost" aria-label={`Delete ${r.name}`} onClick={() => setDeleting(r)}>
                          <Trash2 size={14} />
                        </Button>
                      </div>
                    </motion.li>
                  ))}
                </AnimatePresence>
              </motion.ol>
            )}
          </Card>

          <Card>
            <CardHeader title="Rule change history" sub="Every create, edit, toggle, reorder and delete." />
            {history.length === 0 ? (
              <Empty title="No changes yet" />
            ) : (
              <ul className="divide-y divide-slate-100">
                {history.map((h) => (
                  <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm">
                    <span>
                      <span className="font-mono text-xs text-slate-500">{h.action}</span>{' '}
                      <span className="text-slate-800">{String(h.newValues?.name ?? h.previousValues?.name ?? '')}</span>
                    </span>
                    <span className="text-xs text-slate-500">
                      {api.userName(h.userId)} · {fmtDateTime(h.createdAt)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <RuleTester api={api} />
      </div>

      {editing && <RuleDialog api={api} rule={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {deleting && (
        <Modal
          open
          onClose={() => setDeleting(null)}
          title="Delete rule?"
          description={`“${deleting.name}” stops routing leads. Leads it already assigned stay where they are. The deletion is recorded.`}
          footer={
            <>
              <Button onClick={() => setDeleting(null)}>Cancel</Button>
              <Button variant="danger" onClick={() => run(() => api.deleteRule(deleting.id), 'Rule deleted.') && setDeleting(null)}>
                Delete rule
              </Button>
            </>
          }
        >
          <p className="text-sm text-slate-600">Tip: switching it off keeps it for later.</p>
        </Modal>
      )}
    </div>
  );
}

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)} className={cx('relative h-5 w-9 rounded-full transition-colors', checked ? 'bg-teal-600' : 'bg-slate-300')}>
      <motion.span layout transition={{ type: 'spring', stiffness: 700, damping: 35 }} className={cx('absolute top-0.5 h-4 w-4 rounded-full bg-white shadow', checked ? 'right-0.5' : 'left-0.5')} />
    </button>
  );
}

function ConditionChips({ api, rule }: { api: Api; rule: AssignmentRule }) {
  const c = rule.conditions;
  const chips: string[] = [];
  if (c.sources?.length) chips.push(`Source: ${c.sources.map((s) => SOURCE_LABEL[s]).join(', ')}`);
  if (c.projectIds?.length) chips.push(`Project: ${c.projectIds.map((p) => api.projectName(p)).join(', ')}`);
  if (c.budgetMin) chips.push(`Budget ≥ ${fmtINR(c.budgetMin)}`);
  if (c.budgetMax) chips.push(`Budget ≤ ${fmtINR(c.budgetMax)}`);
  if (!chips.length) chips.push('Any lead');
  return (
    <>
      {chips.map((t) => (
        <Badge key={t}>{t}</Badge>
      ))}
    </>
  );
}

function actionSummary(api: Api, a: RuleAction) {
  switch (a.type) {
    case 'ROUND_ROBIN':
      return `Round robin in ${api.zoneName(a.zoneId)}${a.employeeIds.length ? ` (${a.employeeIds.map((id) => api.userName(id).split(' ')[0]).join(', ')})` : ' (everyone)'}`;
    case 'PERCENT':
      return `Split in ${api.zoneName(a.zoneId)}: ${a.split.map((s) => `${api.userName(s.employeeId).split(' ')[0]} ${s.percent}%`).join(' / ')}`;
    case 'USER':
      return `Always ${api.userName(a.employeeId)}`;
    case 'ZONE_POOL':
      return `${api.zoneName(a.zoneId)} pool`;
  }
}

// ---------------- tester ----------------

function RuleTester({ api }: { api: Api }) {
  const [source, setSource] = useState<LeadSource>('WEBSITE');
  const [projectId, setProjectId] = useState(api.projects()[0]?.id ?? '');
  const [budget, setBudget] = useState('100');
  const [result, setResult] = useState<RoutingResult | null>(null);
  const [runs, setRuns] = useState(0);
  return (
    <Card className="h-fit lg:sticky lg:top-4">
      <CardHeader title="Test a rule" sub="See who would get a lead like this. Nothing is assigned." />
      <div className="space-y-3 p-4">
        <Field label="Source">
          {(id) => (
            <Select id={id} value={source} onChange={(e) => setSource(e.target.value as LeadSource)}>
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
            <Select id={id} value={projectId} onChange={(e) => setProjectId(e.target.value)}>
              <option value="">Not specified</option>
              {api.projects().map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Budget (₹ lakh)">{(id) => <Input id={id} type="number" min={0} value={budget} onChange={(e) => setBudget(e.target.value)} />}</Field>
        <Button
          variant="primary"
          className="w-full"
          onClick={() => {
            setResult(api.testRouting({ source, projectId: projectId || null, requirement: { budgetMax: budget ? Number(budget) * 1e5 : null } }));
            setRuns((n) => n + 1);
          }}
        >
          <FlaskConical size={15} /> Test
        </Button>
        <AnimatePresence mode="wait">
          {result && (
            <motion.div key={runs} initial={{ opacity: 0, y: 8, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -8 }} className={cx('rounded-lg border p-3 text-sm', result.ruleId ? 'border-teal-200 bg-teal-50' : 'border-amber-200 bg-amber-50')}>
              <p className="flex items-center gap-1.5 font-medium text-slate-900">
                <Route size={15} /> {result.assigneeId ? api.userName(result.assigneeId) : result.zoneId ? `${api.zoneName(result.zoneId)} pool` : 'Unassigned (Super Admin)'}
              </p>
              <p className="mt-1 text-xs text-slate-600">{result.explanation}</p>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </Card>
  );
}

// ---------------- builder ----------------

function RuleDialog({ api, rule, onClose }: { api: Api; rule: AssignmentRule | null; onClose: () => void }) {
  const run = useAction();
  const me = api.me();
  const zones = api.zones().filter((z) => z.status === 'ACTIVE');
  const [name, setName] = useState(rule?.name ?? '');
  const [active, setActive] = useState(rule?.active ?? true);
  const [sources, setSources] = useState<LeadSource[]>(rule?.conditions.sources ?? []);
  const [projectIds, setProjectIds] = useState<string[]>(rule?.conditions.projectIds ?? []);
  const [bMin, setBMin] = useState(rule?.conditions.budgetMin ? String(rule.conditions.budgetMin / 1e5) : '');
  const [bMax, setBMax] = useState(rule?.conditions.budgetMax ? String(rule.conditions.budgetMax / 1e5) : '');
  const [type, setType] = useState<RuleAction['type']>(rule?.action.type ?? 'ROUND_ROBIN');
  const [zoneId, setZoneId] = useState(rule?.action.zoneId ?? me.zoneId ?? zones[0]?.id ?? '');
  const employees = api.employeesInZone(zoneId);
  const [rrIds, setRrIds] = useState<string[]>(rule?.action.type === 'ROUND_ROBIN' ? rule.action.employeeIds : []);
  const [split, setSplit] = useState<{ employeeId: string; percent: number }[]>(
    rule?.action.type === 'PERCENT' ? rule.action.split : employees.slice(0, 2).map((u, i) => ({ employeeId: u.id, percent: i === 0 ? 50 : 50 })),
  );
  const [userId, setUserId] = useState(rule?.action.type === 'USER' ? rule.action.employeeId : employees[0]?.id ?? '');
  const splitTotal = split.reduce((a, s) => a + (Number(s.percent) || 0), 0);

  const toggle = <T,>(xs: T[], x: T) => (xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x]);

  const buildAction = (): RuleAction => {
    switch (type) {
      case 'ROUND_ROBIN':
        return { type, zoneId, employeeIds: rrIds };
      case 'PERCENT':
        return { type, zoneId, split: split.map((s) => ({ ...s, percent: Number(s.percent) })) };
      case 'USER':
        return { type, zoneId, employeeId: userId };
      case 'ZONE_POOL':
        return { type, zoneId };
    }
  };

  const save = () => {
    const input: RuleInput = {
      id: rule?.id,
      name,
      active,
      conditions: { sources, projectIds, budgetMin: bMin ? Number(bMin) * 1e5 : null, budgetMax: bMax ? Number(bMax) * 1e5 : null },
      action: buildAction(),
    };
    if (run(() => api.saveRule(input), rule ? 'Rule saved.' : 'Rule created.')) onClose();
  };

  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={rule ? 'Edit rule' : 'New rule'}
      description="When a new lead matches every condition, the action decides who gets it."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={save} disabled={!name.trim()}>
            {rule ? 'Save rule' : 'Create rule'}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-end gap-4">
          <div className="min-w-[16rem] flex-1">
            <Field label="Rule name" required>{(id) => <Input id={id} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Google ads → West split" autoFocus />}</Field>
          </div>
          <label className="flex items-center gap-2 pb-2 text-sm text-slate-700">
            <Toggle checked={active} onChange={setActive} label="Active" /> Active
          </label>
        </div>

        <section>
          <h3 className="mb-2 text-sm font-semibold text-slate-900">When</h3>
          <p className="mb-2 text-xs text-slate-500">Leave a group empty to match anything.</p>
          <p className="mb-1 text-xs font-medium text-slate-600">Source</p>
          <div className="flex flex-wrap gap-1.5">
            {SOURCES.map((s) => (
              <Chip key={s} on={sources.includes(s)} onClick={() => setSources(toggle(sources, s))}>
                {SOURCE_LABEL[s]}
              </Chip>
            ))}
          </div>
          <p className="mb-1 mt-3 text-xs font-medium text-slate-600">Project</p>
          <div className="flex flex-wrap gap-1.5">
            {api.projects().map((p) => (
              <Chip key={p.id} on={projectIds.includes(p.id)} onClick={() => setProjectIds(toggle(projectIds, p.id))}>
                {p.name}
              </Chip>
            ))}
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <Field label="Budget at least (₹ lakh)">{(id) => <Input id={id} type="number" min={0} value={bMin} onChange={(e) => setBMin(e.target.value)} />}</Field>
            <Field label="Budget at most (₹ lakh)">{(id) => <Input id={id} type="number" min={0} value={bMax} onChange={(e) => setBMax(e.target.value)} />}</Field>
          </div>
        </section>

        <section>
          <h3 className="mb-2 text-sm font-semibold text-slate-900">Then</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Action">
              {(id) => (
                <Select id={id} value={type} onChange={(e) => setType(e.target.value as RuleAction['type'])}>
                  {(Object.keys(ACTION_LABEL) as RuleAction['type'][]).map((t) => (
                    <option key={t} value={t}>
                      {ACTION_LABEL[t]}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Zone">
              {(id) => (
                <Select
                  id={id}
                  value={zoneId}
                  disabled={me.role === 'ZONE_ADMIN'}
                  onChange={(e) => {
                    setZoneId(e.target.value);
                    setRrIds([]);
                    const emps = api.employeesInZone(e.target.value);
                    setSplit(emps.slice(0, 2).map((u) => ({ employeeId: u.id, percent: 50 })));
                    setUserId(emps[0]?.id ?? '');
                  }}
                >
                  {zones.map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </div>

          <AnimatePresence mode="wait">
            <motion.div key={type} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.18 }} className="mt-3">
              {type === 'ROUND_ROBIN' && (
                <div>
                  <p className="mb-1 text-xs font-medium text-slate-600">Who takes turns (none selected = everyone in the zone)</p>
                  <div className="flex flex-wrap gap-1.5">
                    {employees.map((u) => (
                      <Chip key={u.id} on={rrIds.includes(u.id)} onClick={() => setRrIds(toggle(rrIds, u.id))}>
                        {u.fullName}
                      </Chip>
                    ))}
                  </div>
                </div>
              )}
              {type === 'PERCENT' && (
                <div className="space-y-2">
                  {split.map((s, i) => (
                    <div key={i} className="flex items-center gap-2">
                      <Select aria-label="Employee" value={s.employeeId} onChange={(e) => setSplit(split.map((x, j) => (j === i ? { ...x, employeeId: e.target.value } : x)))}>
                        {employees.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.fullName}
                          </option>
                        ))}
                      </Select>
                      <Input aria-label="Percent" type="number" min={0} max={100} value={s.percent} onChange={(e) => setSplit(split.map((x, j) => (j === i ? { ...x, percent: Number(e.target.value) } : x)))} className="w-24" />
                      <span className="text-sm text-slate-500">%</span>
                      <Button size="sm" variant="ghost" aria-label="Remove" onClick={() => setSplit(split.filter((_, j) => j !== i))}>
                        <Trash2 size={14} />
                      </Button>
                    </div>
                  ))}
                  <div className="flex items-center justify-between">
                    <Button size="sm" onClick={() => setSplit([...split, { employeeId: employees[0]?.id ?? '', percent: 0 }])}>
                      <Plus size={14} /> Add person
                    </Button>
                    <span className={cx('text-sm font-medium tabular-nums', splitTotal === 100 ? 'text-emerald-700' : 'text-red-700')}>Total {splitTotal}%</span>
                  </div>
                  <div className="flex h-2 overflow-hidden rounded-full bg-slate-100">
                    {split.map((s, i) => (
                      <motion.div key={i} layout className={['bg-teal-600', 'bg-indigo-500', 'bg-amber-500', 'bg-rose-500'][i % 4]} style={{ width: `${Math.min(100, Number(s.percent) || 0)}%` }} />
                    ))}
                  </div>
                </div>
              )}
              {type === 'USER' && (
                <Field label="Employee">
                  {(id) => (
                    <Select id={id} value={userId} onChange={(e) => setUserId(e.target.value)}>
                      {employees.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.fullName}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
              )}
              {type === 'ZONE_POOL' && <p className="text-sm text-slate-600">Leads wait in the zone pool until the Zone Admin assigns them.</p>}
            </motion.div>
          </AnimatePresence>
        </section>
      </div>
    </Modal>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} className={cx('rounded-full border px-3 py-1 text-xs transition-colors', on ? 'border-teal-600 bg-teal-50 text-teal-900' : 'border-slate-200 text-slate-600 hover:border-slate-300')}>
      {children}
    </button>
  );
}
