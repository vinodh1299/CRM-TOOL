import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { useApi } from '../mock/store';
import { ROLE_LABEL } from '../mock/rules';
import type { PermissionFlag, Role, User } from '../mock/types';
import { Badge, Button, Card, Field, Input, Modal, PageHeader, Select, Textarea, tableCls, useAction } from '../components/ui';
import { fmtDateTime } from '../lib/format';

const FLAG_LABEL: Record<PermissionFlag, string> = {
  'asset.register': 'Register assets',
  'asset.edit': 'Edit asset core data',
  'document.archive_any': 'Archive any document in zone',
};

const STATUS_TONE: Record<User['status'], string> = {
  ACTIVE: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  INVITED: 'bg-sky-50 text-sky-800 ring-sky-200',
  INACTIVE: 'bg-slate-100 text-slate-500 ring-slate-200',
  LOCKED: 'bg-red-50 text-red-800 ring-red-200',
};

export function UsersPage() {
  const api = useApi()!;
  const run = useAction();
  const users = api.listUsers();
  const [creating, setCreating] = useState(false);
  const [flagsFor, setFlagsFor] = useState<User | null>(null);
  const [offboard, setOffboard] = useState<User | null>(null);
  const [moving, setMoving] = useState<User | null>(null);

  return (
    <div>
      <PageHeader
        title="Users"
        sub="Users are never deleted, only deactivated. Admins never see or set passwords; new users get an invitation."
        actions={
          <Button variant="primary" onClick={() => setCreating(true)}>
            <Plus size={16} /> New user
          </Button>
        }
      />
      <Card>
        <div className="overflow-x-auto">
          <table className={tableCls.table}>
            <thead>
              <tr>
                <th className={tableCls.th}>Name</th>
                <th className={tableCls.th}>Role / zone</th>
                <th className={tableCls.th}>Status</th>
                <th className={tableCls.th + ' text-right'}>Assets held</th>
                <th className={tableCls.th}>Extra permissions</th>
                <th className={tableCls.th}>Last sign-in</th>
                <th className={tableCls.th}></th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => {
                const held = u.role === 'EMPLOYEE' ? api.userActiveAssets(u.id).length : null;
                const flags = (Object.keys(u.permissionFlags) as PermissionFlag[]).filter((f) => u.permissionFlags[f]);
                return (
                  <tr key={u.id}>
                    <td className={tableCls.td}>
                      <span className="font-medium text-slate-900">{u.fullName}</span>
                      <div className="text-xs text-slate-500">
                        {u.employeeCode} · {u.email}
                      </div>
                    </td>
                    <td className={tableCls.td}>
                      {ROLE_LABEL[u.role]}
                      <div className="text-xs text-slate-500">{u.zoneId ? api.zoneName(u.zoneId) : 'All zones'}</div>
                    </td>
                    <td className={tableCls.td}>
                      <Badge className={STATUS_TONE[u.status]}>{u.status.toLowerCase()}</Badge>
                    </td>
                    <td className={tableCls.td + ' text-right tabular-nums'}>
                      {held === null ? '—' : held > 0 ? <Link to={`/assets?zoneId=${u.zoneId}&employeeId=${u.id}`} className="hover:underline">{held}</Link> : 0}
                    </td>
                    <td className={tableCls.td + ' text-xs'}>{flags.length ? flags.map((f) => FLAG_LABEL[f]).join(', ') : <span className="text-slate-400">None</span>}</td>
                    <td className={tableCls.td + ' whitespace-nowrap text-xs text-slate-500'}>{fmtDateTime(u.lastLoginAt)}</td>
                    <td className={tableCls.td + ' whitespace-nowrap text-right'}>
                      {u.status === 'INVITED' && (
                        <Button size="sm" variant="ghost" onClick={() => run(() => api.setUserStatus(u.id, 'ACTIVE'), `${u.fullName} activated.`)} title="In the real system the user activates by accepting the email invitation">
                          Simulate invite accepted
                        </Button>
                      )}
                      {u.role === 'ZONE_ADMIN' && u.status === 'ACTIVE' && (
                        <Button size="sm" variant="ghost" onClick={() => setFlagsFor(u)}>
                          Permissions
                        </Button>
                      )}
                      {u.role === 'EMPLOYEE' && u.status === 'ACTIVE' && (
                        <Button size="sm" variant="ghost" onClick={() => setMoving(u)}>
                          Move zone
                        </Button>
                      )}
                      {u.status === 'ACTIVE' && (
                        <Button size="sm" variant="ghost" onClick={() => setOffboard(u)}>
                          Deactivate
                        </Button>
                      )}
                      {u.status === 'INACTIVE' && (
                        <Button size="sm" variant="ghost" onClick={() => run(() => api.setUserStatus(u.id, 'ACTIVE'), `${u.fullName} reactivated.`)}>
                          Reactivate
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {creating && <CreateUserDialog onClose={() => setCreating(false)} />}
      {flagsFor && <FlagsDialog user={flagsFor} onClose={() => setFlagsFor(null)} />}
      {offboard && <OffboardDialog user={offboard} onClose={() => setOffboard(null)} />}
      {moving && <MoveZoneDialog user={moving} onClose={() => setMoving(null)} />}
    </div>
  );
}

function CreateUserDialog({ onClose }: { onClose: () => void }) {
  const api = useApi()!;
  const run = useAction();
  const zones = api.zones().filter((z) => z.status === 'ACTIVE');
  const [f, setF] = useState({ fullName: '', email: '', phone: '', role: 'EMPLOYEE' as Role, zoneId: zones[0]?.id ?? '', designation: 'Field Officer', department: 'Field Operations' });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  return (
    <Modal
      open
      onClose={onClose}
      title="New user"
      description="They’ll get an invitation email to set their own password (email is not sent in the prototype)."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={() => run(() => api.createUser({ ...f, zoneId: f.role === 'SUPER_ADMIN' ? null : f.zoneId }), 'User invited.') && onClose()}>
            Send invitation
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Field label="Full name" required>{(id) => <Input id={id} value={f.fullName} onChange={set('fullName')} />}</Field>
        </div>
        <Field label="Work email" required>{(id) => <Input id={id} type="email" value={f.email} onChange={set('email')} />}</Field>
        <Field label="Phone">{(id) => <Input id={id} value={f.phone} onChange={set('phone')} />}</Field>
        <Field label="Role" required hint="To create a Zone Admin, add an employee and promote them on the Zones page.">
          {(id) => (
            <Select id={id} value={f.role} onChange={set('role')}>
              <option value="EMPLOYEE">Employee</option>
              <option value="SUPER_ADMIN">Super Admin</option>
            </Select>
          )}
        </Field>
        {f.role !== 'SUPER_ADMIN' && (
          <Field label="Zone" required>
            {(id) => (
              <Select id={id} value={f.zoneId} onChange={set('zoneId')}>
                {zones.map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}
        <Field label="Designation">{(id) => <Input id={id} value={f.designation} onChange={set('designation')} />}</Field>
        <Field label="Department">{(id) => <Input id={id} value={f.department} onChange={set('department')} />}</Field>
      </div>
    </Modal>
  );
}

function FlagsDialog({ user, onClose }: { user: User; onClose: () => void }) {
  const api = useApi()!;
  const run = useAction();
  const [flags, setFlags] = useState({ ...user.permissionFlags });
  return (
    <Modal
      open
      onClose={onClose}
      title={`Permissions for ${user.fullName}`}
      description="Extra rights on top of the Zone Admin role. Every change is audited."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={() => run(() => api.setPermissions(user.id, flags), 'Permissions saved.') && onClose()}>
            Save
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {(Object.keys(FLAG_LABEL) as PermissionFlag[]).map((f) => (
          <label key={f} className="flex items-center gap-3 text-sm">
            <input type="checkbox" checked={!!flags[f]} onChange={(e) => setFlags({ ...flags, [f]: e.target.checked })} className="h-4 w-4" />
            <span>
              {FLAG_LABEL[f]} <span className="font-mono text-xs text-slate-400">{f}</span>
            </span>
          </label>
        ))}
      </div>
    </Modal>
  );
}

function OffboardDialog({ user, onClose }: { user: User; onClose: () => void }) {
  const api = useApi()!;
  const run = useAction();
  const held = user.role === 'EMPLOYEE' ? api.userActiveAssets(user.id) : [];
  const colleagues = user.zoneId ? api.employeesInZone(user.zoneId).filter((u) => u.id !== user.id) : [];
  const [target, setTarget] = useState(colleagues[0]?.id ?? '');
  const [reason, setReason] = useState('');
  const [replacement, setReplacement] = useState('');
  const [noAdmin, setNoAdmin] = useState(false);
  const isZA = user.role === 'ZONE_ADMIN';

  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={`Deactivate ${user.fullName}`}
      description="Their sessions are revoked at once. Their past activities keep their name."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="danger"
            disabled={held.length > 0 || (isZA && !replacement && !noAdmin)}
            onClick={() =>
              run(() => api.setUserStatus(user.id, 'INACTIVE', { replacementAdminId: replacement || undefined, acceptNoAdmin: noAdmin }), `${user.fullName} deactivated.`) && onClose()
            }
          >
            Deactivate
          </Button>
        </>
      }
    >
      {held.length > 0 && (
        <div className="space-y-4">
          <p className="text-sm text-slate-700">
            {user.fullName} holds <strong>{held.length}</strong> asset(s). Move them before deactivating:
          </p>
          <ul className="max-h-40 overflow-y-auto rounded-md border border-slate-200 text-sm">
            {held.map((a) => (
              <li key={a.id} className="border-b border-slate-100 px-3 py-1.5 last:border-0">
                <span className="font-mono text-xs text-slate-500">{a.assetCode}</span> {a.assetName}
              </li>
            ))}
          </ul>
          <Field label="Reason" required>{(id) => <Textarea id={id} value={reason} onChange={(e) => setReason(e.target.value)} rows={2} placeholder="e.g. Leaving the company" />}</Field>
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-[14rem] flex-1">
              <Field label="Reassign all to">
                {(id) => (
                  <Select id={id} value={target} onChange={(e) => setTarget(e.target.value)}>
                    {colleagues.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.fullName}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            </div>
            <Button disabled={!target || !reason.trim()} onClick={() => run(() => api.bulkReassign(user.id, target, reason), 'Assets reassigned.')}>
              Reassign all
            </Button>
            <Button disabled={!reason.trim()} onClick={() => run(() => api.bulkUnassign(user.id, reason), 'Assets returned to zone pool.')}>
              Return all to pool
            </Button>
          </div>
        </div>
      )}
      {held.length === 0 && !isZA && <p className="text-sm text-slate-700">No assets held. Ready to deactivate.</p>}
      {isZA && (
        <div className="space-y-3">
          <p className="text-sm text-slate-700">{api.zoneName(user.zoneId)} needs a Zone Admin. Name a replacement, or confirm the zone will have none for now.</p>
          <Field label="Replacement Zone Admin">
            {(id) => (
              <Select id={id} value={replacement} onChange={(e) => { setReplacement(e.target.value); setNoAdmin(false); }}>
                <option value="">— None —</option>
                {colleagues.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.fullName}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={noAdmin} onChange={(e) => { setNoAdmin(e.target.checked); if (e.target.checked) setReplacement(''); }} />
            Leave the zone without an admin (flagged on the dashboard)
          </label>
        </div>
      )}
    </Modal>
  );
}

function MoveZoneDialog({ user, onClose }: { user: User; onClose: () => void }) {
  const api = useApi()!;
  const run = useAction();
  const zones = api.zones().filter((z) => z.status === 'ACTIVE' && z.id !== user.zoneId);
  const [zoneId, setZoneId] = useState(zones[0]?.id ?? '');
  const held = api.userActiveAssets(user.id).length;
  return (
    <Modal
      open
      onClose={onClose}
      title={`Move ${user.fullName} to another zone`}
      description={held ? `They hold ${held} asset(s). Reassign or return them first (use Deactivate → Reassign all, then cancel).` : 'They hold no assets, so they can move now.'}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={() => run(() => api.moveUserZone(user.id, zoneId), 'Zone changed.') && onClose()}>
            Move
          </Button>
        </>
      }
    >
      <Field label="New zone">
        {(id) => (
          <Select id={id} value={zoneId} onChange={(e) => setZoneId(e.target.value)}>
            {zones.map((z) => (
              <option key={z.id} value={z.id}>
                {z.name}
              </option>
            ))}
          </Select>
        )}
      </Field>
    </Modal>
  );
}
