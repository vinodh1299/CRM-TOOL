import { useState } from 'react';
import { CheckCircle2, XCircle, Play } from 'lucide-react';
import { runScenarios, scenarios, type ScenarioResult } from '../mock/scenarios';
import { backend } from '../mock/store';
import { Badge, Button, Card, PageHeader } from '../components/ui';

export function TestsPage() {
  const [results, setResults] = useState<ScenarioResult[] | null>(null);
  const passed = results?.filter((r) => r.ok).length ?? 0;
  const violations = backend.checkConstraints();

  return (
    <div>
      <PageHeader
        title="Access-control tests"
        sub="The prototype’s core deliverable (spec 17). Each check runs on a fresh copy of the dummy data, so your current data is untouched. The same checks run with “npm test”."
        actions={
          <Button variant="primary" onClick={() => setResults(runScenarios())}>
            <Play size={15} /> Run {scenarios.length} checks
          </Button>
        }
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-2">
        <Card className="px-4 py-3">
          <p className="text-xs font-medium text-slate-500">Last run</p>
          <p className="mt-1 text-lg font-semibold">
            {results ? (
              <span className={passed === results.length ? 'text-emerald-700' : 'text-red-700'}>
                {passed} of {results.length} passed
              </span>
            ) : (
              <span className="text-slate-400">Not run yet</span>
            )}
          </p>
        </Card>
        <Card className="px-4 py-3">
          <p className="text-xs font-medium text-slate-500">Consistency check on your current data (nightly job in production)</p>
          <p className={`mt-1 text-lg font-semibold ${violations.length ? 'text-red-700' : 'text-emerald-700'}`}>
            {violations.length ? `${violations.length} problem(s)` : 'All constraints hold'}
          </p>
        </Card>
      </div>

      <Card>
        <ul className="divide-y divide-slate-100">
          {scenarios.map((s) => {
            const r = results?.find((x) => x.scenario.id === s.id);
            return (
              <li key={s.id} className="flex items-start gap-3 px-4 py-3">
                <span className="mt-0.5">
                  {!r ? <span className="block h-[18px] w-[18px] rounded-full border-2 border-slate-200" /> : r.ok ? <CheckCircle2 size={18} className="text-emerald-600" /> : <XCircle size={18} className="text-red-600" />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-slate-900">{s.title}</p>
                  {r && !r.ok && <pre className="mt-1 whitespace-pre-wrap rounded bg-red-50 p-2 text-xs text-red-800">{r.error}</pre>}
                </div>
                <Badge>{s.specRef}</Badge>
                {r && <span className="w-14 text-right text-xs tabular-nums text-slate-400">{r.ms.toFixed(0)} ms</span>}
              </li>
            );
          })}
        </ul>
      </Card>
    </div>
  );
}
