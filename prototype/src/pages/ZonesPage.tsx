import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { backend, useApi } from '../mock/store';
import type { Zone } from '../mock/types';
import { Badge, Button, Card, Field, Input, Modal, PageHeader, Select, Textarea, tableCls, useAction } from '../components/ui';

export function ZonesPage() {
  const api = useApi()!;
  const run = useAction();
  const stats = api.zoneStats();
  const [creating, setCreating] = useState(false);
  const [adminFor, setAdminFor] = useState<Zone | null>(null);

  return (
    <div>
      <PageHeader
        title="Zones"
        sub="One active Zone Admin per zone. A zone can be deactivated only when it has no assets or active employees."
        actions={
          <Button variant="primary" onClick={() => setCreating(true)}>
            <Plus size={16} /> New zone
          </Button>
        }
      />
      <Card>
        <div className="overflow-x-auto">
          <table className={tableCls.table}>
            <thead>
              <tr>
                <th className={tableCls.th}>Zone</th>
                <th className={tableCls.th}>Zone Admin</th>
                <th className={tableCls.th + ' text-right'}>Assets</th>
                <th className={tableCls.th + ' text-right'}>Employees</th>
                <th className={tableCls.th}>Status</th>
                <th className={tableCls.th}></th>
              </tr>
            </thead>
            <tbody>
              {stats.map(({ zone, assets, employees, admin }) => (
                <tr key={zone.id}>
                  <td className={tableCls.td}>
                    <span className="font-medium text-slate-900">{zone.name}</span> <span className="font-mono text-xs text-slate-500">{zone.code}</span>
                    <div className="text-xs text-slate-500">{zone.description}</div>
                  </td>
                  <td className={tableCls.td}>{admin ? admin.fullName : <Badge className="bg-amber-50 text-amber-800 ring-amber-200">No admin</Badge>}</td>
                  <td className={tableCls.td + ' text-right tabular-nums'}>
                    <Link to={`/assets?zoneId=${zone.id}`} className="hover:underline">
                      {assets}
                    </Link>
                  </td>
                  <td className={tableCls.td + ' text-right tabular-nums'}>{employees}</td>
                  <td className={tableCls.td}>
                    <Badge className={zone.status === 'ACTIVE' ? 'bg-emerald-50 text-emerald-800 ring-emerald-200' : undefined}>{zone.status.toLowerCase()}</Badge>
                  </td>
                  <td className={tableCls.td + ' whitespace-nowrap text-right'}>
                    {zone.status === 'ACTIVE' && (
                      <Button size="sm" variant="ghost" onClick={() => setAdminFor(zone)}>
                        {admin ? 'Change admin' : 'Set admin'}
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        run(() => api.setZoneStatus(zone.id, zone.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE'), zone.status === 'ACTIVE' ? 'Zone deactivated.' : 'Zone activated.')
                      }
                    >
                      {zone.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {creating && <CreateZoneDialog onClose={() => setCreating(false)} />}
      {adminFor && <ZoneAdminDialog zone={adminFor} onClose={() => setAdminFor(null)} />}
    </div>
  );
}

function CreateZoneDialog({ onClose }: { onClose: () => void }) {
  const api = useApi()!;
  const run = useAction();
  const [f, setF] = useState({ name: '', code: '', description: '' });
  return (
    <Modal
      open
      onClose={onClose}
      title="New zone"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={() => run(() => api.createZone(f), 'Zone created.') && onClose()}>
            Create zone
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Name" required>{(id) => <Input id={id} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="North Zone" />}</Field>
        <Field label="Code" required>{(id) => <Input id={id} value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} placeholder="NZ" />}</Field>
        <Field label="Description">{(id) => <Textarea id={id} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />}</Field>
      </div>
    </Modal>
  );
}

function ZoneAdminDialog({ zone, onClose }: { zone: Zone; onClose: () => void }) {
  const api = useApi()!;
  const run = useAction();
  const candidates = api.employeesInZone(zone.id);
  const [userId, setUserId] = useState(candidates[0]?.id ?? '');
  const held = (id: string) => backend.getState().assets.filter((a) => a.currentEmployeeId === id).length;
  return (
    <Modal
      open
      onClose={onClose}
      title={`Zone Admin for ${zone.name}`}
      description="Promotes an employee of this zone. The current admin, if any, becomes an employee. Zone Admins can’t hold assets."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!userId} onClick={() => run(() => api.setZoneAdmin(zone.id, userId), 'Zone Admin updated.') && onClose()}>
            Make Zone Admin
          </Button>
        </>
      }
    >
      {candidates.length === 0 ? (
        <p className="text-sm text-slate-600">No active employees in this zone.</p>
      ) : (
        <Field label="Employee" required>
          {(id) => (
            <Select id={id} value={userId} onChange={(e) => setUserId(e.target.value)}>
              {candidates.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.fullName} {held(u.id) ? `(holds ${held(u.id)} assets, reassign first)` : ''}
                </option>
              ))}
            </Select>
          )}
        </Field>
      )}
    </Modal>
  );
}
