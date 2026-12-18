import { useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { fadeSwap } from '../components/motion';
import {
  ArrowLeft,
  ArrowRightLeft,
  Archive,
  CheckCircle2,
  Download,
  FileText,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Undo2,
  Upload,
  UserMinus,
  UserPlus,
  Users,
  XCircle,
  Mail,
} from 'lucide-react';
import { backend, useApi } from '../mock/store';
import type { Api } from '../mock/backend';
import { AppError } from '../mock/errors';
import { ACTIVITY_LABEL, STATUS_LABEL, transitionNeedsReason } from '../mock/rules';
import type { Activity, ActivityType, Asset, AssetStatus } from '../mock/types';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  Empty,
  Field,
  Input,
  Modal,
  Select,
  StatusBadge,
  Tabs,
  Textarea,
  cx,
  tableCls,
  useAction,
  useToast,
} from '../components/ui';
import { fmtBytes, fmtDateTime, fromLocalInput, toLocalInput } from '../lib/format';

type Tab = 'overview' | 'activities' | 'assignments' | 'documents';
type Dialog = null | 'zone' | 'transfer' | 'assign' | 'reassign' | 'unassign' | 'status' | 'archive' | 'edit' | 'activity';

export function AssetDetailPage() {
  const { id = '' } = useParams();
  const api = useApi()!;
  const me = api.me();
  const run = useAction();
  const [tab, setTab] = useState<Tab>('overview');
  const [dialog, setDialog] = useState<Dialog>(null);
  const [statusTarget, setStatusTarget] = useState<AssetStatus | null>(null);

  let asset: Asset;
  try {
    asset = api.getAsset(id);
  } catch (e) {
    if (e instanceof AppError && e.statusCode === 404) {
      return (
        <Card className="mx-auto mt-10 max-w-md p-6 text-center">
          <p className="font-medium text-slate-900">Asset not found</p>
          <p className="mt-1 text-sm text-slate-500">It doesn’t exist, or it is no longer assigned to you or your zone.</p>
          <Link to="/assets" className="mt-4 inline-block text-sm font-medium text-teal-800 underline">
            Back to assets
          </Link>
        </Card>
      );
    }
    throw e;
  }

  const isSA = me.role === 'SUPER_ADMIN';
  const isAdmin = me.role !== 'EMPLOYEE';
  const closed = asset.status === 'CLOSED';
  const archived = !!asset.archivedAt;
  const canAssignOps = isAdmin && !archived && (isSA || !closed);
  const transitions = api.allowedTransitions(asset.id);
  const activities = api.listActivities(asset.id);
  const docs = api.listDocuments(asset.id);
  const type = api.assetTypes().find((t) => t.id === asset.assetTypeId);

  const close = () => {
    setDialog(null);
    setStatusTarget(null);
  };

  return (
    <div>
      <Link to="/assets" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
        <ArrowLeft size={15} /> Assets
      </Link>

      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold tracking-tight text-slate-900">{asset.assetName}</h1>
            <StatusBadge status={asset.status} />
            {archived && <Badge className="bg-slate-200 text-slate-700 ring-slate-300">Archived</Badge>}
          </div>
          <p className="mt-1 text-sm text-slate-500">
            <span className="font-mono">{asset.assetCode}</span> · {type?.name} · {asset.currentZoneId ? api.zoneName(asset.currentZoneId) : 'No zone'} ·{' '}
            {asset.currentEmployeeId ? api.userName(asset.currentEmployeeId) : asset.currentZoneId ? 'Zone pool' : 'Unassigned'}
          </p>
          {asset.sourceLeadId && (
            <p className="mt-1 text-sm text-slate-600">
              Converted from a lead.{' '}
              <Link to={`/leads/${asset.sourceLeadId}`} className="font-medium text-teal-800 hover:underline">
                Open lead
              </Link>
            </p>
          )}
          {asset.statusReason && (asset.status === 'ON_HOLD' || asset.status === 'CLOSED') && (
            <p className="mt-1 text-sm text-orange-800">Reason: {asset.statusReason}</p>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          {transitions.map((t) => (
            <Button
              key={t}
              size="sm"
              onClick={() => {
                if (!transitionNeedsReason(asset.status, t)) {
                  run(() => api.changeStatus(asset.id, t, '', asset.version), `Status changed to ${STATUS_LABEL[t]}.`);
                } else {
                  setStatusTarget(t);
                  setDialog('status');
                }
              }}
            >
              {closed ? 'Re-open' : t === 'CLOSED' ? 'Close' : `Mark ${STATUS_LABEL[t].toLowerCase()}`}
            </Button>
          ))}
          {isSA && !asset.currentZoneId && !archived && (
            <Button size="sm" variant="primary" onClick={() => setDialog('zone')}>
              <MapPin size={15} /> Assign to zone
            </Button>
          )}
          {canAssignOps && asset.currentZoneId && !asset.currentEmployeeId && (
            <Button size="sm" variant="primary" onClick={() => setDialog('assign')}>
              <UserPlus size={15} /> Assign employee
            </Button>
          )}
          {canAssignOps && asset.currentEmployeeId && (
            <>
              <Button size="sm" onClick={() => setDialog('reassign')}>
                <Users size={15} /> Reassign
              </Button>
              <Button size="sm" onClick={() => setDialog('unassign')}>
                <UserMinus size={15} /> Return to pool
              </Button>
            </>
          )}
          {isSA && asset.currentZoneId && !archived && (
            <Button size="sm" onClick={() => setDialog('transfer')}>
              <ArrowRightLeft size={15} /> Transfer zone
            </Button>
          )}
          {isSA && !archived && !asset.currentEmployeeId && (
            <Button size="sm" variant="ghost" onClick={() => setDialog('archive')}>
              <Archive size={15} /> Archive
            </Button>
          )}
          {isSA && archived && (
            <Button size="sm" onClick={() => run(() => api.restoreAsset(asset.id, asset.version), 'Asset restored.')}>
              <Undo2 size={15} /> Restore
            </Button>
          )}
        </div>
      </motion.div>

      <Tabs<Tab>
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'overview', label: 'Overview' },
          { id: 'activities', label: `Activities (${activities.length})` },
          { id: 'assignments', label: 'Assignment history' },
          { id: 'documents', label: `Documents (${docs.length})` },
        ]}
      />
      <AnimatePresence mode="wait" initial={false}>
      <motion.div key={tab} {...fadeSwap} className="mt-4">
        {tab === 'overview' && <Overview api={api} asset={asset} onEdit={api.canEditCore(asset.id) ? () => setDialog('edit') : undefined} />}
        {tab === 'activities' && <Activities api={api} asset={asset} activities={activities} onAdd={() => setDialog('activity')} />}
        {tab === 'assignments' && <AssignmentHistory api={api} asset={asset} />}
        {tab === 'documents' && <Documents api={api} asset={asset} />}
      </motion.div>
      </AnimatePresence>

      {dialog === 'zone' && <AssignZoneDialog api={api} asset={asset} onClose={close} />}
      {dialog === 'assign' && <AssignEmployeeDialog api={api} asset={asset} mode="assign" onClose={close} />}
      {dialog === 'reassign' && <AssignEmployeeDialog api={api} asset={asset} mode="reassign" onClose={close} />}
      {dialog === 'unassign' && <UnassignDialog api={api} asset={asset} onClose={close} />}
      {dialog === 'transfer' && <TransferDialog api={api} asset={asset} onClose={close} />}
      {dialog === 'archive' && <ArchiveDialog api={api} asset={asset} onClose={close} />}
      {dialog === 'status' && statusTarget && <StatusDialog api={api} asset={asset} to={statusTarget} onClose={close} />}
      {dialog === 'edit' && <EditDialog api={api} asset={asset} onClose={close} />}
      {dialog === 'activity' && <ActivityDialog api={api} asset={asset} onClose={close} />}
    </div>
  );
}

// ------------------------------- tabs -------------------------------

function Overview({ api, asset, onEdit }: { api: Api; asset: Asset; onEdit?: () => void }) {
  const row = (label: string, value: ReactNode) => (
    <div className="grid grid-cols-3 gap-3 py-2 text-sm">
      <dt className="text-slate-500">{label}</dt>
      <dd className="col-span-2 text-slate-900">{value || '—'}</dd>
    </div>
  );
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader
          title="Details"
          action={
            onEdit && (
              <Button size="sm" variant="ghost" onClick={onEdit}>
                <Pencil size={14} /> Edit
              </Button>
            )
          }
        />
        <dl className="divide-y divide-slate-100 px-4">
          {row('Asset code', <span className="font-mono">{asset.assetCode}</span>)}
          {row('Description', asset.description)}
          {row('Registered', `${fmtDateTime(asset.createdAt)} by ${api.userName(asset.createdBy)}`)}
          {row('Last updated', fmtDateTime(asset.updatedAt))}
          {row('Version', asset.version)}
        </dl>
      </Card>
      <Card>
        <CardHeader title="Owner and location" />
        <dl className="divide-y divide-slate-100 px-4">
          {row('Owner', asset.ownerName)}
          {row(
            'Contact',
            <a href={`tel:${asset.ownerContact}`} className="inline-flex items-center gap-1 text-teal-800 hover:underline">
              <Phone size={13} /> {asset.ownerContact}
            </a>,
          )}
          {row(
            'Email',
            asset.ownerEmail && (
              <a href={`mailto:${asset.ownerEmail}`} className="inline-flex items-center gap-1 text-teal-800 hover:underline">
                <Mail size={13} /> {asset.ownerEmail}
              </a>
            ),
          )}
          {row('Address', `${asset.address}, ${asset.city}, ${asset.state} ${asset.postalCode}`)}
        </dl>
      </Card>
    </div>
  );
}

function Activities({ api, asset, activities, onAdd }: { api: Api; asset: Asset; activities: Activity[]; onAdd: () => void }) {
  const me = api.me();
  const run = useAction();
  const [editing, setEditing] = useState<Activity | null>(null);
  const [cancelling, setCancelling] = useState<Activity | null>(null);
  const writable = !asset.archivedAt && (me.role === 'SUPER_ADMIN' || asset.status !== 'CLOSED');
  const now = Date.now();

  return (
    <Card>
      <CardHeader
        title="Activities"
        sub="Everyone who works on this asset sees the full history, labelled by author."
        action={
          writable && (
            <Button size="sm" variant="primary" onClick={onAdd}>
              <Plus size={15} /> Add activity
            </Button>
          )
        }
      />
      {activities.length === 0 ? (
        <Empty title="No activities yet">Log calls, visits, meetings and notes here.</Empty>
      ) : (
        <ol className="divide-y divide-slate-100">
          {activities.map((a) => {
            const cancelled = a.status === 'CANCELLED';
            const overdue = a.status === 'PLANNED' && new Date(a.activityAt).getTime() < now;
            const fuPending = a.status === 'COMPLETED' && a.nextFollowUpAt && !a.followUpDoneAt;
            return (
              <li key={a.id} className="px-4 py-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge>{ACTIVITY_LABEL[a.activityType]}</Badge>
                      <span className={cx('text-sm font-medium text-slate-900', cancelled && 'text-slate-400 line-through')}>{a.subject}</span>
                      {a.status === 'PLANNED' && <Badge className={overdue ? 'bg-red-50 text-red-800 ring-red-200' : 'bg-sky-50 text-sky-800 ring-sky-200'}>{overdue ? 'Overdue' : 'Planned'}</Badge>}
                      {cancelled && <Badge className="bg-slate-100 text-slate-500 ring-slate-200">Cancelled</Badge>}
                    </div>
                    {a.description && <p className={cx('mt-1 whitespace-pre-line text-sm text-slate-600', cancelled && 'line-through opacity-60')}>{a.description}</p>}
                    {cancelled && a.cancelledReason && <p className="mt-1 text-xs text-slate-500">Cancelled: {a.cancelledReason}</p>}
                    <p className="mt-1 text-xs text-slate-500">
                      {api.userName(a.authorId)} · {fmtDateTime(a.activityAt)}
                      {a.nextFollowUpAt && ` · Next follow-up ${fmtDateTime(a.nextFollowUpAt)}${a.followUpDoneAt ? ' (done)' : ''}`}
                      {a.updatedAt !== a.createdAt && ' · edited'}
                    </p>
                  </div>
                  {writable && !cancelled && (
                    <div className="flex gap-1">
                      {(a.status === 'PLANNED' || fuPending) && (
                        <Button size="sm" variant="ghost" onClick={() => run(() => api.completeActivity(a.id), a.status === 'PLANNED' ? 'Marked done.' : 'Follow-up recorded.')}>
                          <CheckCircle2 size={14} /> {a.status === 'PLANNED' ? 'Mark done' : 'Follow-up done'}
                        </Button>
                      )}
                      {api.canEditActivity(a.id) && (
                        <Button size="sm" variant="ghost" onClick={() => setEditing(a)}>
                          <Pencil size={14} /> Edit
                        </Button>
                      )}
                      {(me.role !== 'EMPLOYEE' || a.authorId === me.id) && (
                        <Button size="sm" variant="ghost" onClick={() => setCancelling(a)}>
                          <XCircle size={14} /> Cancel
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {editing && <ActivityDialog api={api} asset={asset} existing={editing} onClose={() => setEditing(null)} />}
      {cancelling && (
        <ReasonDialog
          title="Cancel activity"
          description="Activities are never deleted. It stays visible, struck through, with your reason."
          confirmLabel="Cancel activity"
          danger
          onClose={() => setCancelling(null)}
          onConfirm={(reason) => run(() => api.cancelActivity(cancelling.id, reason), 'Activity cancelled.') !== undefined}
        />
      )}
    </Card>
  );
}

function AssignmentHistory({ api, asset }: { api: Api; asset: Asset }) {
  const h = api.assignmentHistory(asset.id);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader title="Employee assignments" />
        {h.employees.length === 0 ? (
          <Empty title="Never assigned to an employee" />
        ) : (
          <div className="overflow-x-auto">
            <table className={tableCls.table}>
              <thead>
                <tr>
                  <th className={tableCls.th}>Employee</th>
                  <th className={tableCls.th}>Period</th>
                  <th className={tableCls.th}>Reason</th>
                </tr>
              </thead>
              <tbody>
                {h.employees.map((e) => (
                  <tr key={e.id}>
                    <td className={tableCls.td}>
                      <span className="font-medium text-slate-900">{api.userName(e.employeeId)}</span>
                      <div className="mt-0.5 flex gap-1">
                        <Badge>{e.action.toLowerCase()}</Badge>
                        {e.status === 'ACTIVE' && <Badge className="bg-emerald-50 text-emerald-800 ring-emerald-200">current</Badge>}
                      </div>
                    </td>
                    <td className={tableCls.td + ' whitespace-nowrap text-xs'}>
                      {fmtDateTime(e.startedAt)}
                      <br />→ {e.endedAt ? fmtDateTime(e.endedAt) : 'now'}
                    </td>
                    <td className={tableCls.td + ' text-xs'}>
                      {e.reason || '—'}
                      <div className="text-slate-500">by {api.userName(e.assignedBy)}</div>
                      {e.endReason && <div className="mt-1 text-slate-500">Ended: {e.endReason}</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <Card>
        <CardHeader title="Zone assignments" />
        {h.zones.length === 0 ? (
          <Empty title="Not yet assigned to a zone" />
        ) : (
          <ul className="divide-y divide-slate-100">
            {h.zones.map((z) => (
              <li key={z.id} className="px-4 py-2.5 text-sm">
                <div className="flex items-center gap-2">
                  <span className="font-medium text-slate-900">{api.zoneName(z.zoneId)}</span>
                  {z.status === 'ACTIVE' && <Badge className="bg-emerald-50 text-emerald-800 ring-emerald-200">current</Badge>}
                </div>
                <p className="mt-0.5 text-xs text-slate-500">
                  {fmtDateTime(z.startedAt)} → {z.endedAt ? fmtDateTime(z.endedAt) : 'now'} · by {api.userName(z.assignedBy)}
                  {z.reason && ` · ${z.reason}`}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

const DOC_CATEGORIES = ['General', 'Identity proof', 'Ownership document', 'Inspection report', 'Photo', 'Correspondence'];

function Documents({ api, asset }: { api: Api; asset: Asset }) {
  const me = api.me();
  const run = useAction();
  const toast = useToast();
  const [category, setCategory] = useState(DOC_CATEGORIES[0]);
  const docs = api.listDocuments(asset.id);
  const writable = !asset.archivedAt && (me.role === 'SUPER_ADMIN' || asset.status !== 'CLOSED');

  const onFiles = async (files: FileList | null) => {
    if (!files) return;
    for (const f of Array.from(files).slice(0, 20)) {
      const head = new Uint8Array(await f.slice(0, 8).arrayBuffer());
      run(() => api.uploadDocument(asset.id, { fileName: f.name, mimeType: f.type, size: f.size, head, category, blob: f }), `Uploaded ${f.name}.`);
    }
  };

  const download = (docId: string) => {
    const signed = run(() => api.getDownloadUrl(docId));
    if (!signed) return;
    try {
      const { blob, doc } = backend.resolveSignedUrl(signed.url);
      const href = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = href;
      a.download = doc.originalFileName;
      a.click();
      setTimeout(() => URL.revokeObjectURL(href), 1000);
      toast({ kind: 'ok', text: 'Signed download link issued (valid 60 seconds). Download recorded in the audit log.' });
    } catch (e) {
      toast({ kind: 'err', text: e instanceof Error ? e.message : String(e) });
    }
  };

  return (
    <Card>
      <CardHeader title="Documents" sub="PDF, JPG, PNG, DOCX or XLSX, up to 15 MB. Files are checked by content, not just extension." />
      {writable && (
        <div className="flex flex-wrap items-end gap-2 border-b border-slate-100 p-4">
          <Field label="Category">
            {(id) => (
              <Select id={id} value={category} onChange={(e) => setCategory(e.target.value)} className="w-52">
                {DOC_CATEGORIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </Select>
            )}
          </Field>
          <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md bg-teal-700 px-3.5 text-sm font-medium text-white hover:bg-teal-800">
            <Upload size={15} /> Upload files
            <input type="file" multiple className="sr-only" accept=".pdf,.jpg,.jpeg,.png,.docx,.xlsx" onChange={(e) => { onFiles(e.target.files); e.target.value = ''; }} />
          </label>
        </div>
      )}
      {docs.length === 0 ? (
        <Empty title="No documents" />
      ) : (
        <ul className="divide-y divide-slate-100">
          {docs.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div className="flex min-w-0 items-start gap-3">
                <FileText size={20} className="mt-0.5 shrink-0 text-slate-400" />
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-slate-900">{d.originalFileName}</p>
                  <p className="text-xs text-slate-500">
                    {d.category} · {fmtBytes(d.fileSize)} · {api.userName(d.uploadedBy)} · {fmtDateTime(d.uploadedAt)}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Badge className={d.scanStatus === 'PENDING' ? 'bg-amber-50 text-amber-800 ring-amber-200' : 'bg-slate-100 text-slate-600 ring-slate-200'}>
                  {d.scanStatus === 'SKIPPED' ? 'Scan skipped (prototype)' : d.scanStatus === 'PENDING' ? 'Scanning…' : d.scanStatus.toLowerCase()}
                </Badge>
                <Button size="sm" onClick={() => download(d.id)}>
                  <Download size={14} /> Download
                </Button>
                {writable && (
                  <Button size="sm" variant="ghost" onClick={() => run(() => api.archiveDocument(d.id), 'Document archived.')} title="Archive">
                    <Archive size={14} />
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

// ------------------------------- dialogs -------------------------------

function ReasonDialog({
  title,
  description,
  confirmLabel,
  onConfirm,
  onClose,
  danger,
  required = true,
  children,
}: {
  title: string;
  description?: ReactNode;
  confirmLabel: string;
  onConfirm: (reason: string) => boolean;
  onClose: () => void;
  danger?: boolean;
  required?: boolean;
  children?: ReactNode;
}) {
  const [reason, setReason] = useState('');
  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      description={description}
      footer={
        <>
          <Button onClick={onClose}>Back</Button>
          <Button variant={danger ? 'danger' : 'primary'} disabled={required && !reason.trim()} onClick={() => onConfirm(reason) && onClose()}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {children}
        <Field label={required ? 'Reason' : 'Note'} required={required}>
          {(id) => <Textarea id={id} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />}
        </Field>
      </div>
    </Modal>
  );
}

function AssignZoneDialog({ api, asset, onClose }: { api: Api; asset: Asset; onClose: () => void }) {
  const run = useAction();
  const zones = api.zones().filter((z) => z.status === 'ACTIVE');
  const [zoneId, setZoneId] = useState(zones[0]?.id ?? '');
  const [version] = useState(asset.version);
  return (
    <ReasonDialog
      title="Assign to zone"
      description="The zone’s admin can then assign it to an employee."
      confirmLabel="Assign to zone"
      required={false}
      onClose={onClose}
      onConfirm={(reason) => run(() => api.assignZone(asset.id, zoneId, reason, version), `Assigned to ${api.zoneName(zoneId)}.`) !== undefined}
    >
      <Field label="Zone" required>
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
    </ReasonDialog>
  );
}

function AssignEmployeeDialog({ api, asset, mode, onClose }: { api: Api; asset: Asset; mode: 'assign' | 'reassign'; onClose: () => void }) {
  const run = useAction();
  const options = api.assignableEmployees(asset.id);
  const [employeeId, setEmployeeId] = useState(options[0]?.id ?? '');
  const [version] = useState(asset.version);
  const workload = (uid: string) => api.listAssets({ employeeId: uid }).length;
  const label = mode === 'assign' ? 'Assign employee' : 'Reassign';
  return (
    <ReasonDialog
      title={label}
      description={
        mode === 'reassign'
          ? `${api.userName(asset.currentEmployeeId)} loses access as soon as you confirm. The new employee sees the full history.`
          : `Only active employees of ${api.zoneName(asset.currentZoneId)} can be picked.`
      }
      confirmLabel={label}
      required={mode === 'reassign'}
      onClose={onClose}
      onConfirm={(reason) =>
        run(
          () => (mode === 'assign' ? api.assignEmployee(asset.id, employeeId, reason, version) : api.reassign(asset.id, employeeId, reason, version)),
          `${mode === 'assign' ? 'Assigned to' : 'Reassigned to'} ${api.userName(employeeId)}.`,
        ) !== undefined
      }
    >
      {options.length === 0 ? (
        <p className="text-sm text-amber-800">No other active employees in this zone.</p>
      ) : (
        <Field label="Employee" required>
          {(id) => (
            <Select id={id} value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
              {options.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.fullName} — {u.designation} ({workload(u.id)} assets)
                </option>
              ))}
            </Select>
          )}
        </Field>
      )}
    </ReasonDialog>
  );
}

function UnassignDialog({ api, asset, onClose }: { api: Api; asset: Asset; onClose: () => void }) {
  const run = useAction();
  const [version] = useState(asset.version);
  return (
    <ReasonDialog
      title="Return to zone pool"
      description={`${api.userName(asset.currentEmployeeId)} loses access. The asset stays in ${api.zoneName(asset.currentZoneId)} with no employee.`}
      confirmLabel="Return to pool"
      onClose={onClose}
      onConfirm={(reason) => run(() => api.unassign(asset.id, reason, version), 'Returned to zone pool.') !== undefined}
    />
  );
}

function TransferDialog({ api, asset, onClose }: { api: Api; asset: Asset; onClose: () => void }) {
  const run = useAction();
  const zones = api.zones().filter((z) => z.status === 'ACTIVE' && z.id !== asset.currentZoneId);
  const [zoneId, setZoneId] = useState(zones[0]?.id ?? '');
  const [employeeId, setEmployeeId] = useState('');
  const [version] = useState(asset.version);
  const employees = zoneId ? api.employeesInZone(zoneId) : [];
  return (
    <ReasonDialog
      title="Transfer to another zone"
      description="Takes effect immediately. The current zone’s admin and employee lose access; all history moves with the asset."
      confirmLabel="Transfer"
      onClose={onClose}
      onConfirm={(reason) => run(() => api.transfer(asset.id, zoneId, employeeId || null, reason, version), `Transferred to ${api.zoneName(zoneId)}.`) !== undefined}
    >
      <Field label="Destination zone" required>
        {(id) => (
          <Select id={id} value={zoneId} onChange={(e) => { setZoneId(e.target.value); setEmployeeId(''); }}>
            {zones.map((z) => (
              <option key={z.id} value={z.id}>
                {z.name}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field label="Destination employee" hint="Optional. Leave empty to put it in the destination zone pool.">
        {(id) => (
          <Select id={id} value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
            <option value="">Zone pool (no employee)</option>
            {employees.map((u) => (
              <option key={u.id} value={u.id}>
                {u.fullName}
              </option>
            ))}
          </Select>
        )}
      </Field>
    </ReasonDialog>
  );
}

function ArchiveDialog({ api, asset, onClose }: { api: Api; asset: Asset; onClose: () => void }) {
  const run = useAction();
  return (
    <ReasonDialog
      title="Archive asset"
      description="Hidden from lists and from Zone Admins. A Super Admin can restore it."
      confirmLabel="Archive"
      danger
      onClose={onClose}
      onConfirm={(reason) => run(() => api.archiveAsset(asset.id, reason, asset.version), 'Asset archived.') !== undefined}
    />
  );
}

function StatusDialog({ api, asset, to, onClose }: { api: Api; asset: Asset; to: AssetStatus; onClose: () => void }) {
  const run = useAction();
  const title = asset.status === 'CLOSED' ? 'Re-open asset' : to === 'CLOSED' ? 'Close asset' : `Mark ${STATUS_LABEL[to].toLowerCase()}`;
  return (
    <ReasonDialog
      title={title}
      description={to === 'CLOSED' ? 'Closed assets are read-only for everyone except Super Admins.' : undefined}
      confirmLabel={title}
      onClose={onClose}
      onConfirm={(reason) => run(() => api.changeStatus(asset.id, to, reason, asset.version), `Status changed to ${STATUS_LABEL[to]}.`) !== undefined}
    />
  );
}

function EditDialog({ api, asset, onClose }: { api: Api; asset: Asset; onClose: () => void }) {
  const run = useAction();
  const [f, setF] = useState({
    assetName: asset.assetName,
    description: asset.description,
    ownerName: asset.ownerName,
    ownerContact: asset.ownerContact,
    ownerEmail: asset.ownerEmail,
    address: asset.address,
    city: asset.city,
    state: asset.state,
    postalCode: asset.postalCode,
  });
  const [version] = useState(asset.version);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title="Edit asset"
      description="Changes are recorded in the audit log with the previous values."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={() => run(() => api.updateAsset(asset.id, f, version), 'Asset updated.') && onClose()}>
            Save changes
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Field label="Asset name" required>{(id) => <Input id={id} value={f.assetName} onChange={set('assetName')} />}</Field>
        </div>
        <div className="sm:col-span-2">
          <Field label="Description">{(id) => <Textarea id={id} value={f.description} onChange={set('description')} />}</Field>
        </div>
        <Field label="Owner name" required>{(id) => <Input id={id} value={f.ownerName} onChange={set('ownerName')} />}</Field>
        <Field label="Contact number" required>{(id) => <Input id={id} value={f.ownerContact} onChange={set('ownerContact')} />}</Field>
        <Field label="Email">{(id) => <Input id={id} value={f.ownerEmail} onChange={set('ownerEmail')} />}</Field>
        <Field label="PIN code" required>{(id) => <Input id={id} value={f.postalCode} onChange={set('postalCode')} />}</Field>
        <div className="sm:col-span-2">
          <Field label="Address" required>{(id) => <Input id={id} value={f.address} onChange={set('address')} />}</Field>
        </div>
        <Field label="City" required>{(id) => <Input id={id} value={f.city} onChange={set('city')} />}</Field>
        <Field label="State" required>{(id) => <Input id={id} value={f.state} onChange={set('state')} />}</Field>
      </div>
    </Modal>
  );
}

const ACTIVITY_TYPES: ActivityType[] = ['CALL', 'MEETING', 'EMAIL', 'VISIT', 'FOLLOW_UP', 'NOTE', 'OTHER'];

function ActivityDialog({ api, asset, existing, onClose }: { api: Api; asset: Asset; existing?: Activity; onClose: () => void }) {
  const run = useAction();
  const [type, setType] = useState<ActivityType>(existing?.activityType ?? 'CALL');
  const [status, setStatus] = useState<'COMPLETED' | 'PLANNED'>(existing?.status === 'PLANNED' ? 'PLANNED' : 'COMPLETED');
  const [subject, setSubject] = useState(existing?.subject ?? '');
  const [description, setDescription] = useState(existing?.description ?? '');
  const [at, setAt] = useState(toLocalInput(existing ? new Date(existing.activityAt) : new Date()));
  const [next, setNext] = useState(existing?.nextFollowUpAt ? toLocalInput(new Date(existing.nextFollowUpAt)) : '');

  const save = () => {
    const ok = existing
      ? run(() => api.editActivity(existing.id, { subject, description, activityAt: fromLocalInput(at), nextFollowUpAt: next ? fromLocalInput(next) : null }), 'Activity updated.')
      : run(
          () => api.addActivity(asset.id, { activityType: type, status, subject, description, activityAt: fromLocalInput(at), nextFollowUpAt: next ? fromLocalInput(next) : null }),
          'Activity added.',
        );
    if (ok) onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={existing ? 'Edit activity' : 'Add activity'}
      description={existing ? 'You can edit your own activity for 24 hours after creating it.' : `On ${asset.assetCode}. You can edit it for 24 hours; after that it’s locked.`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={save} disabled={!subject.trim()}>
            {existing ? 'Save changes' : 'Add activity'}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {!existing && (
          <>
            <Field label="Type" required>
              {(id) => (
                <Select id={id} value={type} onChange={(e) => setType(e.target.value as ActivityType)}>
                  {ACTIVITY_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {ACTIVITY_LABEL[t]}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Status" required>
              {(id) => (
                <Select id={id} value={status} onChange={(e) => setStatus(e.target.value as 'COMPLETED' | 'PLANNED')}>
                  <option value="COMPLETED">Done</option>
                  <option value="PLANNED">Planned</option>
                </Select>
              )}
            </Field>
          </>
        )}
        <div className="sm:col-span-2">
          <Field label="Subject" required>{(id) => <Input id={id} value={subject} onChange={(e) => setSubject(e.target.value)} autoFocus />}</Field>
        </div>
        <div className="sm:col-span-2">
          <Field label="Details">{(id) => <Textarea id={id} rows={4} value={description} onChange={(e) => setDescription(e.target.value)} />}</Field>
        </div>
        <Field label={status === 'PLANNED' ? 'Planned for (IST)' : 'When (IST)'} required>
          {(id) => <Input id={id} type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} />}
        </Field>
        <Field label="Next follow-up (IST)" hint="Optional reminder date.">
          {(id) => <Input id={id} type="datetime-local" value={next} onChange={(e) => setNext(e.target.value)} />}
        </Field>
      </div>
    </Modal>
  );
}

