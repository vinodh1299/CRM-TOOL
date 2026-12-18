import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Plus, Search } from 'lucide-react';
import { useApi } from '../mock/store';
import { STATUS_LABEL } from '../mock/rules';
import type { AssetStatus } from '../mock/types';
import { Button, Card, Empty, Input, PageHeader, Select, StatusBadge, tableCls } from '../components/ui';
import { fmtDate } from '../lib/format';

const PAGE_SIZE = 25;

export function AssetsPage() {
  const api = useApi()!;
  const me = api.me();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const status = (params.get('status') ?? '') as AssetStatus | '';
  const zoneId = params.get('zoneId') ?? '';
  const employeeId = params.get('employeeId') ?? '';
  const archived = params.get('archived') === '1';
  const page = Math.max(1, Number(params.get('page') ?? 1));

  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    if (k !== 'page') next.delete('page');
    setParams(next, { replace: true });
  };

  const rows = api.listAssets({ q, status, zoneId, employeeId, archived });
  const pageRows = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const types = new Map(api.assetTypes().map((t) => [t.id, t.name]));
  const zones = api.zones();
  const employees =
    me.role === 'EMPLOYEE' ? [] : me.role === 'ZONE_ADMIN' ? api.employeesInZone(me.zoneId!) : zoneId ? api.employeesInZone(zoneId) : [];

  return (
    <div>
      <PageHeader
        title={me.role === 'EMPLOYEE' ? 'My assets' : me.role === 'ZONE_ADMIN' ? `${api.zoneName(me.zoneId)} assets` : 'All assets'}
        sub={`${rows.length} ${rows.length === 1 ? 'asset' : 'assets'}`}
        actions={
          api.canRegister() && (
            <Button variant="primary" onClick={() => navigate('/assets/new')}>
              <Plus size={16} /> Register asset
            </Button>
          )
        }
      />

      <Card>
        <div className="flex flex-wrap gap-2 border-b border-slate-100 p-3">
          <div className="relative min-w-[14rem] flex-1">
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <Input value={q} onChange={(e) => set('q', e.target.value)} placeholder="Search code, name, owner, address" className="pl-9" aria-label="Search assets" />
          </div>
          <Select value={status} onChange={(e) => set('status', e.target.value)} className="w-auto" aria-label="Status">
            <option value="">All statuses</option>
            {Object.entries(STATUS_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
          {me.role === 'SUPER_ADMIN' && (
            <Select value={zoneId} onChange={(e) => { set('zoneId', e.target.value); }} className="w-auto" aria-label="Zone">
              <option value="">All zones</option>
              {zones.map((z) => (
                <option key={z.id} value={z.id}>
                  {z.name}
                </option>
              ))}
            </Select>
          )}
          {employees.length > 0 && (
            <Select value={employeeId} onChange={(e) => set('employeeId', e.target.value)} className="w-auto" aria-label="Employee">
              <option value="">All employees</option>
              {employees.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.fullName}
                </option>
              ))}
            </Select>
          )}
          {me.role === 'SUPER_ADMIN' && (
            <label className="flex items-center gap-2 px-1 text-sm text-slate-600">
              <input type="checkbox" checked={archived} onChange={(e) => set('archived', e.target.checked ? '1' : '')} />
              Archived
            </label>
          )}
        </div>

        {rows.length === 0 ? (
          <Empty title="No assets match">{me.role === 'EMPLOYEE' ? 'Assets assigned to you appear here.' : 'Try clearing the filters.'}</Empty>
        ) : (
          <>
            {/* table on wider screens */}
            <div className="hidden overflow-x-auto md:block">
              <table className={tableCls.table}>
                <thead>
                  <tr>
                    <th className={tableCls.th}>Asset</th>
                    <th className={tableCls.th}>Type</th>
                    <th className={tableCls.th}>Owner</th>
                    {me.role !== 'EMPLOYEE' && <th className={tableCls.th}>Zone / employee</th>}
                    <th className={tableCls.th}>Status</th>
                    <th className={tableCls.th}>Updated</th>
                  </tr>
                </thead>
                <tbody>
                  {pageRows.map((a) => (
                    <tr key={a.id} className="cursor-pointer hover:bg-slate-50" onClick={() => navigate(`/assets/${a.id}`)}>
                      <td className={tableCls.td}>
                        <Link to={`/assets/${a.id}`} className="font-medium text-slate-900 hover:underline" onClick={(e) => e.stopPropagation()}>
                          {a.assetName}
                        </Link>
                        <div className="font-mono text-xs text-slate-500">{a.assetCode}</div>
                      </td>
                      <td className={tableCls.td}>{types.get(a.assetTypeId)}</td>
                      <td className={tableCls.td}>
                        {a.ownerName}
                        <div className="text-xs text-slate-500">{a.address.split(',').slice(-1)[0].trim()}</div>
                      </td>
                      {me.role !== 'EMPLOYEE' && (
                        <td className={tableCls.td}>
                          {a.currentZoneId ? api.zoneName(a.currentZoneId) : <span className="text-slate-400">No zone</span>}
                          <div className="text-xs text-slate-500">{a.currentEmployeeId ? api.userName(a.currentEmployeeId) : a.currentZoneId ? 'Zone pool' : ''}</div>
                        </td>
                      )}
                      <td className={tableCls.td}>
                        <StatusBadge status={a.status} />
                      </td>
                      <td className={tableCls.td + ' whitespace-nowrap text-slate-500'}>{fmtDate(a.updatedAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {/* cards on phones (D15: employee screens mobile-friendly) */}
            <ul className="divide-y divide-slate-100 md:hidden">
              {pageRows.map((a) => (
                <li key={a.id}>
                  <Link to={`/assets/${a.id}`} className="block px-4 py-3 active:bg-slate-50">
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-sm font-medium text-slate-900">{a.assetName}</span>
                      <StatusBadge status={a.status} />
                    </div>
                    <p className="mt-0.5 font-mono text-xs text-slate-500">{a.assetCode}</p>
                    <p className="mt-1 text-xs text-slate-600">
                      {a.ownerName} · {a.address}
                    </p>
                  </Link>
                </li>
              ))}
            </ul>
            {pages > 1 && (
              <div className="flex items-center justify-between border-t border-slate-100 px-4 py-2 text-sm text-slate-600">
                <span>
                  Page {page} of {pages}
                </span>
                <div className="flex gap-2">
                  <Button size="sm" disabled={page <= 1} onClick={() => set('page', String(page - 1))}>
                    Previous
                  </Button>
                  <Button size="sm" disabled={page >= pages} onClick={() => set('page', String(page + 1))}>
                    Next
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </Card>
    </div>
  );
}
