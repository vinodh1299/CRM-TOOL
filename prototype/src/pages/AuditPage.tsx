import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Search } from 'lucide-react';
import { useApi } from '../mock/store';
import { Card, Empty, Input, PageHeader, Select, tableCls } from '../components/ui';
import { fmtDateTime } from '../lib/format';

const ACTION_GROUPS = [
  ['', 'All actions'],
  ['asset.', 'Assets'],
  ['assignment.', 'Assignments'],
  ['activity.', 'Activities'],
  ['document.', 'Documents'],
  ['user.', 'Users'],
  ['zone.', 'Zones'],
  ['lead.', 'Leads'],
  ['rule.', 'Lead rules'],
  ['visit.', 'Site visits'],
  ['attendance.', 'Attendance'],
  ['spend.', 'Marketing spend'],
  ['settings.', 'Settings'],
  ['auth.', 'Sign-ins'],
];

export function AuditPage() {
  const api = useApi()!;
  const me = api.me();
  const [action, setAction] = useState('');
  const [q, setQ] = useState('');
  const logs = api.auditLogs({ action, q }).slice(0, 300);
  const assets = new Map(api.listAssets().map((a) => [a.id, a]));

  const fmtValues = (v: Record<string, unknown> | null) =>
    v
      ? Object.entries(v)
          .map(([k, val]) => `${k}: ${k.toLowerCase().endsWith('zoneid') ? api.zoneName(String(val)) : k === 'employeeId' ? (val ? api.userName(String(val)) : '—') : String(val)}`)
          .join(', ')
      : '';

  return (
    <div>
      <PageHeader
        title="Audit log"
        sub={
          me.role === 'ZONE_ADMIN'
            ? `Limited view: asset, assignment, activity and document events for assets currently in ${api.zoneName(me.zoneId)}.`
            : 'Append-only. Every change, sign-in and document download.'
        }
      />
      <Card>
        <div className="flex flex-wrap gap-2 border-b border-slate-100 p-3">
          <div className="relative min-w-[14rem] flex-1">
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" className="pl-9" aria-label="Search audit log" />
          </div>
          <Select value={action} onChange={(e) => setAction(e.target.value)} className="w-auto" aria-label="Action">
            {ACTION_GROUPS.filter(([k]) => me.role === 'SUPER_ADMIN' || !['user.', 'zone.', 'auth.', 'lead.', 'rule.', 'visit.', 'attendance.', 'spend.', 'settings.'].includes(k)).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </div>
        {logs.length === 0 ? (
          <Empty title="No entries" />
        ) : (
          <div className="overflow-x-auto">
            <table className={tableCls.table}>
              <thead>
                <tr>
                  <th className={tableCls.th}>When</th>
                  <th className={tableCls.th}>Who</th>
                  <th className={tableCls.th}>Action</th>
                  <th className={tableCls.th}>Asset</th>
                  <th className={tableCls.th}>Change</th>
                  <th className={tableCls.th}>Request</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((l) => {
                  const a = l.assetId ? assets.get(l.assetId) : undefined;
                  return (
                    <tr key={l.id}>
                      <td className={tableCls.td + ' whitespace-nowrap text-xs'}>{fmtDateTime(l.createdAt)}</td>
                      <td className={tableCls.td + ' whitespace-nowrap'}>{l.userId ? api.userName(l.userId) : 'System'}</td>
                      <td className={tableCls.td + ' whitespace-nowrap font-mono text-xs'}>{l.action}</td>
                      <td className={tableCls.td + ' whitespace-nowrap font-mono text-xs'}>
                        {a ? (
                          <Link to={`/assets/${a.id}`} className="text-teal-800 hover:underline">
                            {a.assetCode}
                          </Link>
                        ) : (
                          ''
                        )}
                      </td>
                      <td className={tableCls.td + ' text-xs'}>
                        {l.previousValues && <div className="text-slate-500">from {fmtValues(l.previousValues)}</div>}
                        {l.newValues && <div>{l.previousValues ? 'to ' : ''}{fmtValues(l.newValues)}</div>}
                      </td>
                      <td className={tableCls.td + ' font-mono text-[11px] text-slate-400'}>{l.requestId}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
