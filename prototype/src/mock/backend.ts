/**
 * In-memory mock backend. Stands in for the NestJS API + PostgreSQL in the
 * prototype. Every rule the spec puts on the backend is enforced here, not in
 * the UI:
 *  - guards: authenticated, ACTIVE account, role, resource scope, permission flag (8.3)
 *  - scoped list queries; out-of-scope lookups return 404 (8.3)
 *  - transactions: each mutation runs on a draft copy and commits only if it
 *    finishes and the database constraints still hold (7.3, 4.7, 15.2)
 *  - optimistic version check on assets (4.8)
 *  - append-only audit log with redaction (8.7)
 */
import type {
  Activity,
  ActivityStatus,
  ActivityType,
  Asset,
  AssetStatus,
  AuditLog,
  DbState,
  DocumentMeta,
  EmployeeAssignment,
  Lead,
  LeadSource,
  PermissionFlags,
  Role,
  User,
  UserStatus,
  Zone,
  ZoneAssignment,
} from './types';
import { AppError, badRequest, blocked, conflict, forbidden, notFound, unauthorized } from './errors';
import {
  ACTIVITY_EDIT_WINDOW_MS,
  ALLOWED_EXTENSIONS,
  COMPLETED_TYPES,
  COMPLETED_TYPES_MAX_FUTURE_MS,
  DOCUMENT_ARCHIVE_WINDOW_MS,
  MAX_UPLOAD_BYTES,
  SIGNED_URL_TTL_MS,
  allowedTransitions,
  magicBytesMatch,
  transitionNeedsReason,
} from './rules';
import { istDayStart } from './time';
import { checkLeadConstraints, createLeadModule, openLeadsOf } from './leads';
import { canViewLead, createFieldModule } from './field';
import { buildLeadReport } from './reports';

export interface BackendOptions {
  now?: () => Date;
  onCommit?: (state: DbState) => void;
}

export interface RegisterAssetInput {
  assetTypeId: string;
  assetName: string;
  description?: string;
  ownerName: string;
  ownerContact: string;
  ownerEmail?: string;
  address: string;
  city: string;
  state: string;
  postalCode: string;
}

export interface ActivityInput {
  activityType: ActivityType;
  subject: string;
  description?: string;
  activityAt: string;
  nextFollowUpAt?: string | null;
  status: Extract<ActivityStatus, 'PLANNED' | 'COMPLETED'>;
}

export interface UploadInput {
  fileName: string;
  mimeType: string;
  size: number;
  head: Uint8Array;
  category: string;
  blob?: Blob;
}

export interface CreateUserInput {
  fullName: string;
  email: string;
  phone: string;
  role: Role;
  zoneId: string | null;
  designation: string;
  department: string;
}

export type TransferFailPoint = 'after_close_employee' | 'after_close_zone' | 'after_open_zone';

export interface FollowUpItem {
  activity: Activity;
  asset: Asset;
  dueAt: string;
  kind: 'planned' | 'next_follow_up';
  bucket: 'overdue' | 'today' | 'upcoming' | 'later';
}

export interface MyHistoryEntry {
  activityId: string;
  assetCode: string;
  /** Only set while the user still has access to the asset. */
  assetId: string | null;
  activityType: ActivityType;
  subject: string;
  activityAt: string;
  status: ActivityStatus;
}

export type Backend = ReturnType<typeof createBackend>;
export type Api = ReturnType<Backend['forUser']>;

const SENSITIVE_KEYS = /password|token|secret|mfa/i;

function redact(v: Record<string, unknown> | null): Record<string, unknown> | null {
  if (!v) return v;
  const out: Record<string, unknown> = {};
  for (const [k, val] of Object.entries(v)) out[k] = SENSITIVE_KEYS.test(k) ? '[REDACTED]' : val;
  return out;
}

function pick<T extends object>(o: T, keys: (keyof T)[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of keys) out[k as string] = o[k];
  return out;
}

function requireText(v: string | undefined | null, field: string): string {
  const t = (v ?? '').trim();
  if (!t) throw badRequest('VALIDATION_FAILED', `${field} is required.`);
  return t;
}

/**
 * Simulates the database constraints of spec 7.3. Runs at the end of every
 * transaction; a violation aborts the commit, exactly as Postgres would.
 */
export function checkConstraints(d: DbState): string[] {
  const errors: string[] = [];
  const activeZone = new Map<string, ZoneAssignment>();
  for (const za of d.zoneAssignments) {
    if ((za.status === 'ACTIVE') !== (za.endedAt === null))
      errors.push(`chk_zone_status violated on ${za.id}`);
    if (za.endedAt === null) {
      if (activeZone.has(za.assetId)) errors.push(`uq_asset_active_zone violated for ${za.assetId}`);
      activeZone.set(za.assetId, za);
    }
  }
  const activeEmp = new Map<string, EmployeeAssignment>();
  for (const ea of d.employeeAssignments) {
    if ((ea.status === 'ACTIVE') !== (ea.endedAt === null))
      errors.push(`chk_emp_status violated on ${ea.id}`);
    if (ea.endedAt === null) {
      if (activeEmp.has(ea.assetId)) errors.push(`uq_asset_active_employee violated for ${ea.assetId}`);
      activeEmp.set(ea.assetId, ea);
      // trigger: employee must belong to the asset's active zone
      const zone = activeZone.get(ea.assetId);
      const emp = d.users.find((u) => u.id === ea.employeeId);
      if (!zone || !emp || emp.zoneId !== zone.zoneId)
        errors.push(`trg_employee_zone violated for ${ea.assetId}`);
      if (zone && ea.zoneAssignmentId !== zone.id)
        errors.push(`employee assignment ${ea.id} not tied to active zone stay`);
    }
  }
  const admins = new Map<string, string>();
  for (const u of d.users) {
    if (u.role === 'SUPER_ADMIN' ? u.zoneId !== null : u.zoneId === null)
      errors.push(`chk_zone_required violated for ${u.id}`);
    if (u.role === 'ZONE_ADMIN' && u.status === 'ACTIVE' && u.zoneId) {
      if (admins.has(u.zoneId)) errors.push(`uq_zone_active_admin violated for ${u.zoneId}`);
      admins.set(u.zoneId, u.id);
    }
  }
  // cache consistency (the nightly check in 14.4)
  for (const a of d.assets) {
    const z = activeZone.get(a.id)?.zoneId ?? null;
    const e = activeEmp.get(a.id)?.employeeId ?? null;
    if (a.currentZoneId !== z) errors.push(`cache current_zone_id stale for ${a.assetCode}`);
    if (a.currentEmployeeId !== e) errors.push(`cache current_employee_id stale for ${a.assetCode}`);
  }
  errors.push(...checkLeadConstraints(d));
  return errors;
}

export function createBackend(initial: DbState, opts: BackendOptions = {}) {
  let state: DbState = initial;
  const listeners = new Set<() => void>();
  const now = opts.now ?? (() => new Date());
  const iso = () => now().toISOString();

  /** Signed URL tokens -> doc id + expiry. Not persisted, like a real signer. */
  const signedUrls = new Map<string, { docId: string; expiresAt: number }>();
  /** Object storage (MinIO/Spaces stand-in). Uploaded bytes live in memory only. */
  const objectStore = new Map<string, Blob>();

  function emit() {
    opts.onCommit?.(state);
    listeners.forEach((l) => l());
  }

  /** Run a mutation as one transaction: draft copy, constraints check, commit. */
  function tx<T>(fn: (d: DbState, requestId: string) => T): T {
    const draft = structuredClone(state);
    draft.seq.request += 1;
    const requestId = `req_${draft.seq.request.toString(36).padStart(5, '0')}`;
    const result = fn(draft, requestId);
    const violations = checkConstraints(draft);
    if (violations.length) {
      throw new AppError(500, 'CONSTRAINT_VIOLATION', 'Database constraint violated', violations);
    }
    state = draft;
    emit();
    return result;
  }

  function nextId(d: DbState, prefix: string) {
    d.seq.id += 1;
    return `${prefix}_${d.seq.id.toString(36)}`;
  }

  function randomKey() {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }

  function audit(
    d: DbState,
    requestId: string,
    actor: User | null,
    action: string,
    entityType: string,
    entityId: string,
    assetId: string | null,
    previousValues: Record<string, unknown> | null,
    newValues: Record<string, unknown> | null,
  ) {
    d.seq.audit += 1;
    const entry: AuditLog = {
      id: d.seq.audit,
      userId: actor?.id ?? null,
      action,
      entityType,
      entityId,
      assetId,
      previousValues: redact(previousValues),
      newValues: redact(newValues),
      requestId,
      createdAt: iso(),
    };
    d.auditLogs.push(entry);
  }

  // ---------- guards and access policy (spec 8.3, AccessPolicyService) ----------

  function requireActor(d: DbState, userId: string): User {
    const u = d.users.find((x) => x.id === userId);
    if (!u) throw unauthorized();
    if (u.status !== 'ACTIVE') throw unauthorized('This account is not active.');
    return u;
  }

  function requireRole(actor: User, ...roles: Role[]) {
    if (!roles.includes(actor.role)) throw forbidden();
  }

  function hasFlag(actor: User, flag: keyof PermissionFlags) {
    return actor.role === 'SUPER_ADMIN' || actor.permissionFlags[flag] === true;
  }

  /** Access follows CURRENT assignment (D3). */
  function canView(actor: User, asset: Asset): boolean {
    if (actor.role === 'SUPER_ADMIN') return true;
    if (asset.archivedAt) return false;
    if (actor.role === 'ZONE_ADMIN') return asset.currentZoneId !== null && asset.currentZoneId === actor.zoneId;
    return asset.currentEmployeeId === actor.id;
  }

  /** Scoped "query": the scope is applied while selecting, never fetch-all-then-filter in the UI. */
  function scopedAssets(d: DbState, actor: User): Asset[] {
    switch (actor.role) {
      case 'SUPER_ADMIN':
        return d.assets;
      case 'ZONE_ADMIN':
        return d.assets.filter((a) => !a.archivedAt && a.currentZoneId === actor.zoneId);
      case 'EMPLOYEE':
        return d.assets.filter((a) => !a.archivedAt && a.currentEmployeeId === actor.id);
    }
  }

  function getVisibleAsset(d: DbState, actor: User, assetId: string): Asset {
    const a = d.assets.find((x) => x.id === assetId);
    if (!a || !canView(actor, a)) throw notFound('Asset');
    return a;
  }

  /** Row lock + optimistic version check (4.8). The draft copy is our row lock. */
  function lockAsset(d: DbState, actor: User, assetId: string, expectedVersion?: number): Asset {
    const a = getVisibleAsset(d, actor, assetId);
    if (expectedVersion !== undefined && a.version !== expectedVersion) throw conflict();
    return a;
  }

  function touch(a: Asset) {
    a.version += 1;
    a.updatedAt = iso();
  }

  function assertWritable(actor: User, a: Asset) {
    if (actor.role !== 'SUPER_ADMIN' && a.status === 'CLOSED')
      throw blocked('ASSET_CLOSED', 'This asset is closed. Only a Super Admin can change it.');
  }

  function activeZoneAssignment(d: DbState, assetId: string) {
    return d.zoneAssignments.find((z) => z.assetId === assetId && z.endedAt === null) ?? null;
  }
  function activeEmployeeAssignment(d: DbState, assetId: string) {
    return d.employeeAssignments.find((e) => e.assetId === assetId && e.endedAt === null) ?? null;
  }

  function requireAssignableEmployee(d: DbState, employeeId: string, zoneId: string): User {
    const emp = d.users.find((u) => u.id === employeeId);
    if (!emp || emp.role !== 'EMPLOYEE' || emp.status !== 'ACTIVE')
      throw badRequest('INVALID_EMPLOYEE', 'Pick an active employee.');
    if (emp.zoneId !== zoneId)
      throw badRequest('EMPLOYEE_NOT_IN_ZONE', 'The employee must belong to the asset’s zone.');
    return emp;
  }

  function closeEmployeeAssignment(d: DbState, actor: User, ea: EmployeeAssignment, reason: string) {
    ea.endedAt = iso();
    ea.status = 'CLOSED';
    ea.endedBy = actor.id;
    ea.endReason = reason;
  }

  function openEmployeeAssignment(
    d: DbState,
    actor: User,
    asset: Asset,
    zoneAssignmentId: string,
    employeeId: string,
    action: EmployeeAssignment['action'],
    reason: string,
  ) {
    const ea: EmployeeAssignment = {
      id: nextId(d, 'ea'),
      assetId: asset.id,
      zoneAssignmentId,
      employeeId,
      assignedBy: actor.id,
      action,
      reason,
      startedAt: iso(),
      endedAt: null,
      endedBy: null,
      endReason: null,
      status: 'ACTIVE',
    };
    d.employeeAssignments.push(ea);
    asset.currentEmployeeId = employeeId;
    return ea;
  }

  function openZoneAssignment(d: DbState, actor: User, asset: Asset, zoneId: string, reason: string) {
    const za: ZoneAssignment = {
      id: nextId(d, 'za'),
      assetId: asset.id,
      zoneId,
      assignedBy: actor.id,
      reason,
      startedAt: iso(),
      endedAt: null,
      status: 'ACTIVE',
    };
    d.zoneAssignments.push(za);
    asset.currentZoneId = zoneId;
    return za;
  }

  function requireActiveZone(d: DbState, zoneId: string): Zone {
    const z = d.zones.find((x) => x.id === zoneId);
    if (!z || z.status !== 'ACTIVE') throw badRequest('INVALID_ZONE', 'Pick an active zone.');
    return z;
  }

  function activeSuperAdmins(d: DbState) {
    return d.users.filter((u) => u.role === 'SUPER_ADMIN' && u.status === 'ACTIVE');
  }

  function activeAssetsOf(d: DbState, employeeId: string) {
    return d.assets.filter((a) => a.currentEmployeeId === employeeId);
  }

  function getVisibleActivity(d: DbState, actor: User, activityId: string) {
    const act = d.activities.find((x) => x.id === activityId);
    if (!act) throw notFound('Activity');
    const asset = d.assets.find((a) => a.id === act.assetId);
    // checked through the parent asset's scope (8.3)
    if (!asset || !canView(actor, asset)) throw notFound('Activity');
    return { act, asset };
  }

  function getVisibleDocument(d: DbState, actor: User, docId: string) {
    const doc = d.documents.find((x) => x.id === docId);
    if (!doc) throw notFound('Document');
    const asset = d.assets.find((a) => a.id === doc.assetId);
    if (!asset || !canView(actor, asset)) throw notFound('Document');
    return { doc, asset };
  }

  function followUpsFor(d: DbState, actor: User): FollowUpItem[] {
    const assets = new Map(scopedAssets(d, actor).map((a) => [a.id, a]));
    const t = now();
    const startToday = istDayStart(t);
    const endToday = startToday + 86400000;
    const items: FollowUpItem[] = [];
    for (const act of d.activities) {
      const asset = assets.get(act.assetId);
      if (!asset) continue;
      let dueAt: string | null = null;
      let kind: FollowUpItem['kind'] = 'planned';
      if (act.status === 'PLANNED') dueAt = act.nextFollowUpAt ?? act.activityAt;
      else if (act.status === 'COMPLETED' && act.nextFollowUpAt && !act.followUpDoneAt) {
        dueAt = act.nextFollowUpAt;
        kind = 'next_follow_up';
      }
      if (!dueAt) continue;
      const due = new Date(dueAt).getTime();
      const bucket: FollowUpItem['bucket'] =
        due < t.getTime() ? 'overdue' : due < endToday ? 'today' : due < t.getTime() + 86400000 * 7 ? 'upcoming' : 'later';
      items.push({ activity: act, asset, dueAt, kind, bucket });
    }
    return items.sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  }

  // ------------------------------- public API -------------------------------

  const leadCtx = { getState: () => state, tx, audit, nextId, requireActor, now };
  const leadModule = createLeadModule(leadCtx);
  const fieldModule = createFieldModule(leadCtx);

  function forUser(userId: string) {
    const me = () => requireActor(state, userId);

    const core = {
      me,

      // ---------- lookups ----------
      zones(): Zone[] {
        const actor = me();
        if (actor.role === 'SUPER_ADMIN') return state.zones;
        return state.zones.filter((z) => z.id === actor.zoneId);
      },
      assetTypes() {
        me();
        return state.assetTypes.filter((t) => t.active);
      },
      /** Names for display (author labels on history). Exposes no personal data beyond name. */
      userName(id: string | null): string {
        me();
        if (!id) return '—';
        return state.users.find((u) => u.id === id)?.fullName ?? 'Unknown user';
      },
      zoneName(id: string | null): string {
        me();
        if (!id) return '—';
        return state.zones.find((z) => z.id === id)?.name ?? 'Unknown zone';
      },

      // ---------- assets ----------
      listAssets(filter: { q?: string; status?: AssetStatus | ''; zoneId?: string; employeeId?: string; archived?: boolean } = {}) {
        const actor = me();
        const q = filter.q?.trim().toLowerCase();
        return scopedAssets(state, actor)
          .filter((a) => (filter.archived ? a.archivedAt !== null : a.archivedAt === null))
          .filter((a) => !filter.status || a.status === filter.status)
          .filter((a) => !filter.zoneId || a.currentZoneId === filter.zoneId)
          .filter((a) => !filter.employeeId || a.currentEmployeeId === filter.employeeId)
          .filter(
            (a) =>
              !q ||
              [a.assetCode, a.assetName, a.ownerName, a.address, a.city].some((f) => f.toLowerCase().includes(q)),
          )
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      },

      getAsset(assetId: string): Asset {
        return getVisibleAsset(state, me(), assetId);
      },

      allowedTransitions(assetId: string): AssetStatus[] {
        const actor = me();
        const a = getVisibleAsset(state, actor, assetId);
        if (a.archivedAt) return [];
        return allowedTransitions(actor, a);
      },

      canRegister(): boolean {
        const actor = me();
        return actor.role === 'SUPER_ADMIN' || (actor.role === 'ZONE_ADMIN' && hasFlag(actor, 'asset.register'));
      },

      canEditCore(assetId: string): boolean {
        const actor = me();
        const a = getVisibleAsset(state, actor, assetId);
        return actor.role === 'SUPER_ADMIN' || (actor.role === 'ZONE_ADMIN' && hasFlag(actor, 'asset.edit') && a.status !== 'CLOSED');
      },

      /** Duplicate warning (4.2 step 6). Codes are only revealed to Super Admins. */
      findDuplicates(ownerContact: string, address: string): { count: number; codes: string[] } {
        const actor = me();
        const c = ownerContact.replace(/\D/g, '');
        const ad = address.trim().toLowerCase();
        if (!c || !ad) return { count: 0, codes: [] };
        const hits = state.assets.filter(
          (a) => a.ownerContact.replace(/\D/g, '') === c && a.address.trim().toLowerCase() === ad,
        );
        return { count: hits.length, codes: actor.role === 'SUPER_ADMIN' ? hits.map((a) => a.assetCode) : [] };
      },

      registerAsset(input: RegisterAssetInput): { asset: Asset; duplicateCount: number } {
        return tx((d, rid) => {
          const actor = requireActor(d, userId);
          if (actor.role === 'EMPLOYEE') throw forbidden();
          if (actor.role === 'ZONE_ADMIN' && !hasFlag(actor, 'asset.register'))
            throw forbidden('You need the “Register assets” permission. Ask a Super Admin.');
          if (!d.assetTypes.some((t) => t.id === input.assetTypeId && t.active))
            throw badRequest('INVALID_TYPE', 'Pick an asset type.');
          const year = now().getFullYear();
          d.seq.asset += 1;
          const t = iso();
          const asset: Asset = {
            id: nextId(d, 'ast'),
            assetCode: `AST-${year}-${String(d.seq.asset).padStart(6, '0')}`,
            assetTypeId: input.assetTypeId,
            assetName: requireText(input.assetName, 'Asset name'),
            description: input.description?.trim() ?? '',
            ownerName: requireText(input.ownerName, 'Owner name'),
            ownerContact: requireText(input.ownerContact, 'Owner contact'),
            ownerEmail: input.ownerEmail?.trim() ?? '',
            address: requireText(input.address, 'Address'),
            city: requireText(input.city, 'City'),
            state: requireText(input.state, 'State'),
            postalCode: requireText(input.postalCode, 'Postal code'),
            status: 'NEW',
            statusReason: null,
            currentZoneId: null,
            currentEmployeeId: null,
            version: 1,
            archivedAt: null,
            createdBy: actor.id,
            createdAt: t,
            updatedAt: t,
          };
          const c = asset.ownerContact.replace(/\D/g, '');
          const duplicateCount = d.assets.filter(
            (a) => a.ownerContact.replace(/\D/g, '') === c && a.address.trim().toLowerCase() === asset.address.toLowerCase(),
          ).length;
          d.assets.push(asset);
          audit(d, rid, actor, 'asset.create', 'asset', asset.id, asset.id, null, pick(asset, ['assetCode', 'assetName', 'status']));
          // 4.2 step 5: a Zone Admin's registration lands in their zone
          if (actor.role === 'ZONE_ADMIN' && actor.zoneId) {
            const za = openZoneAssignment(d, actor, asset, actor.zoneId, 'Registered by Zone Admin');
            asset.status = 'IN_ZONE';
            audit(d, rid, actor, 'assignment.zone_assign', 'zone_assignment', za.id, asset.id, null, { zoneId: actor.zoneId });
          }
          return { asset, duplicateCount };
        });
      },

      updateAsset(assetId: string, patch: Partial<RegisterAssetInput>, expectedVersion: number): Asset {
        return tx((d, rid) => {
          const actor = requireActor(d, userId);
          const a = lockAsset(d, actor, assetId, expectedVersion);
          if (actor.role === 'EMPLOYEE') throw forbidden();
          if (actor.role === 'ZONE_ADMIN' && !hasFlag(actor, 'asset.edit'))
            throw forbidden('You need the “Edit asset data” permission.');
          assertWritable(actor, a);
          const fields: (keyof RegisterAssetInput)[] = [
            'assetName', 'description', 'ownerName', 'ownerContact', 'ownerEmail', 'address', 'city', 'state', 'postalCode', 'assetTypeId',
          ];
          const prev: Record<string, unknown> = {};
          const next: Record<string, unknown> = {};
          for (const f of fields) {
            const v = patch[f];
            if (v === undefined || v === a[f]) continue;
            if (f !== 'description' && f !== 'ownerEmail') requireText(v, f);
            prev[f] = a[f];
            next[f] = v;
            (a as unknown as Record<string, unknown>)[f] = typeof v === 'string' ? v.trim() : v;
          }
          if (!Object.keys(next).length) return a;
          touch(a);
          audit(d, rid, actor, 'asset.update', 'asset', a.id, a.id, prev, next);
          return a;
        });
      },

      changeStatus(assetId: string, to: AssetStatus, reason: string, expectedVersion: number): Asset {
        return tx((d, rid) => {
          const actor = requireActor(d, userId);
          const a = lockAsset(d, actor, assetId, expectedVersion);
          if (a.archivedAt) throw blocked('ASSET_ARCHIVED', 'Restore the asset first.');
          const allowed = allowedTransitions(actor, a);
          if (!allowed.includes(to))
            throw blocked('INVALID_TRANSITION', `Cannot move from ${a.status} to ${to}.`);
          if (transitionNeedsReason(a.status, to)) requireText(reason, 'Reason');
          const prev = { status: a.status };
          const action = a.status === 'CLOSED' ? 'asset.reopen' : to === 'CLOSED' ? 'asset.close' : 'asset.status_change';
          a.status = to;
          a.statusReason = reason.trim() || null;
          touch(a);
          audit(d, rid, actor, action, 'asset', a.id, a.id, prev, { status: to, reason: a.statusReason });
          return a;
        });
      },

      archiveAsset(assetId: string, reason: string, expectedVersion: number) {
        return tx((d, rid) => {
          const actor = requireActor(d, userId);
          const a = lockAsset(d, actor, assetId, expectedVersion);
          requireRole(actor, 'SUPER_ADMIN');
          requireText(reason, 'Reason');
          if (a.currentEmployeeId) throw blocked('ASSET_ASSIGNED', 'Unassign the employee before archiving.');
          a.archivedAt = iso();
          touch(a);
          audit(d, rid, actor, 'asset.archive', 'asset', a.id, a.id, null, { reason });
          return a;
        });
      },

      restoreAsset(assetId: string, expectedVersion: number) {
        return tx((d, rid) => {
          const actor = requireActor(d, userId);
          requireRole(actor, 'SUPER_ADMIN');
          const a = lockAsset(d, actor, assetId, expectedVersion);
          a.archivedAt = null;
          touch(a);
          audit(d, rid, actor, 'asset.restore', 'asset', a.id, a.id, null, null);
          return a;
        });
      },

      // ---------- assignments (spec 4.3 - 4.7) ----------
      assignableEmployees(assetId: string): User[] {
        const actor = me();
        const a = getVisibleAsset(state, actor, assetId);
        if (actor.role === 'EMPLOYEE') throw forbidden();
        return state.users.filter(
          (u) => u.role === 'EMPLOYEE' && u.status === 'ACTIVE' && u.zoneId === a.currentZoneId && u.id !== a.currentEmployeeId,
        );
      },

      employeesInZone(zoneId: string): User[] {
        const actor = me();
        if (actor.role === 'EMPLOYEE') throw forbidden();
        if (actor.role === 'ZONE_ADMIN' && actor.zoneId !== zoneId) throw notFound('Zone');
        return state.users.filter((u) => u.role === 'EMPLOYEE' && u.status === 'ACTIVE' && u.zoneId === zoneId);
      },

      assignZone(assetId: string, zoneId: string, reason: string, expectedVersion: number) {
        return tx((d, rid) => {
          const actor = requireActor(d, userId);
          requireRole(actor, 'SUPER_ADMIN');
          const a = lockAsset(d, actor, assetId, expectedVersion);
          if (activeZoneAssignment(d, a.id)) throw blocked('ALREADY_IN_ZONE', 'Asset already has a zone. Use Transfer instead.');
          if (a.archivedAt) throw blocked('ASSET_ARCHIVED', 'Restore the asset first.');
          requireActiveZone(d, zoneId);
          const za = openZoneAssignment(d, actor, a, zoneId, reason.trim());
          a.status = 'IN_ZONE';
          touch(a);
          audit(d, rid, actor, 'assignment.zone_assign', 'zone_assignment', za.id, a.id, { status: 'NEW' }, { zoneId, status: 'IN_ZONE' });
          return a;
        });
      },

      assignEmployee(assetId: string, employeeId: string, note: string, expectedVersion: number) {
        return tx((d, rid) => {
          const actor = requireActor(d, userId);
          requireRole(actor, 'SUPER_ADMIN', 'ZONE_ADMIN');
          const a = lockAsset(d, actor, assetId, expectedVersion);
          assertWritable(actor, a);
          const za = activeZoneAssignment(d, a.id);
          if (!za) throw blocked('NO_ZONE', 'Assign the asset to a zone first.');
          if (activeEmployeeAssignment(d, a.id)) throw blocked('ALREADY_ASSIGNED', 'Asset already has an employee. Use Reassign.');
          requireAssignableEmployee(d, employeeId, za.zoneId);
          const ea = openEmployeeAssignment(d, actor, a, za.id, employeeId, 'ASSIGN', note.trim());
          const prevStatus = a.status;
          if (a.status === 'IN_ZONE') a.status = 'ASSIGNED';
          touch(a);
          audit(d, rid, actor, 'assignment.assign', 'employee_assignment', ea.id, a.id, { status: prevStatus }, { employeeId, status: a.status });
          return a;
        });
      },

      reassign(assetId: string, employeeId: string, reason: string, expectedVersion: number) {
        return tx((d, rid) => {
          const actor = requireActor(d, userId);
          requireRole(actor, 'SUPER_ADMIN', 'ZONE_ADMIN');
          const a = lockAsset(d, actor, assetId, expectedVersion);
          assertWritable(actor, a);
          const why = requireText(reason, 'Reason');
          const current = activeEmployeeAssignment(d, a.id);
          if (!current) throw blocked('NOT_ASSIGNED', 'Asset has no employee. Use Assign.');
          if (current.employeeId === employeeId) throw badRequest('SAME_EMPLOYEE', 'Pick a different employee.');
          const za = activeZoneAssignment(d, a.id)!;
          requireAssignableEmployee(d, employeeId, za.zoneId);
          closeEmployeeAssignment(d, actor, current, why);
          const ea = openEmployeeAssignment(d, actor, a, za.id, employeeId, 'REASSIGN', why);
          touch(a);
          audit(d, rid, actor, 'assignment.reassign', 'employee_assignment', ea.id, a.id, { employeeId: current.employeeId }, { employeeId, reason: why });
          return a;
        });
      },

      unassign(assetId: string, reason: string, expectedVersion: number) {
        return tx((d, rid) => {
          const actor = requireActor(d, userId);
          requireRole(actor, 'SUPER_ADMIN', 'ZONE_ADMIN');
          const a = lockAsset(d, actor, assetId, expectedVersion);
          assertWritable(actor, a);
          const why = requireText(reason, 'Reason');
          const current = activeEmployeeAssignment(d, a.id);
          if (!current) throw blocked('NOT_ASSIGNED', 'Asset has no employee.');
          closeEmployeeAssignment(d, actor, current, why);
          a.currentEmployeeId = null;
          const prevStatus = a.status;
          if (a.status !== 'CLOSED') a.status = 'IN_ZONE';
          touch(a);
          audit(d, rid, actor, 'assignment.unassign', 'employee_assignment', current.id, a.id, { employeeId: current.employeeId, status: prevStatus }, { employeeId: null, status: a.status, reason: why });
          return a;
        });
      },

      transfer(
        assetId: string,
        toZoneId: string,
        employeeId: string | null,
        reason: string,
        expectedVersion: number,
        testOpts: { failAt?: TransferFailPoint } = {},
      ) {
        return tx((d, rid) => {
          const actor = requireActor(d, userId);
          requireRole(actor, 'SUPER_ADMIN');
          const a = lockAsset(d, actor, assetId, expectedVersion);
          const why = requireText(reason, 'Reason');
          const fromZa = activeZoneAssignment(d, a.id);
          if (!fromZa) throw blocked('NO_ZONE', 'Asset has no zone. Use Assign zone.');
          if (fromZa.zoneId === toZoneId) throw badRequest('SAME_ZONE', 'Pick a different zone.');
          requireActiveZone(d, toZoneId);
          if (employeeId) requireAssignableEmployee(d, employeeId, toZoneId);
          const prev = { zoneId: fromZa.zoneId, employeeId: a.currentEmployeeId, status: a.status };

          const ea = activeEmployeeAssignment(d, a.id);
          if (ea) closeEmployeeAssignment(d, actor, ea, `Zone transfer: ${why}`);
          a.currentEmployeeId = null;
          if (testOpts.failAt === 'after_close_employee') throw new Error('Simulated failure mid-transfer');

          fromZa.endedAt = iso();
          fromZa.status = 'CLOSED';
          if (testOpts.failAt === 'after_close_zone') throw new Error('Simulated failure mid-transfer');

          const newZa = openZoneAssignment(d, actor, a, toZoneId, why);
          if (testOpts.failAt === 'after_open_zone') throw new Error('Simulated failure mid-transfer');

          if (employeeId) openEmployeeAssignment(d, actor, a, newZa.id, employeeId, 'ASSIGN', why);
          if (a.status !== 'CLOSED') a.status = employeeId ? 'ASSIGNED' : 'IN_ZONE';
          touch(a);
          audit(d, rid, actor, 'assignment.transfer', 'zone_assignment', newZa.id, a.id, prev, { zoneId: toZoneId, employeeId, status: a.status, reason: why });
          return a;
        });
      },

      assignmentHistory(assetId: string) {
        const actor = me();
        getVisibleAsset(state, actor, assetId);
        return {
          zones: state.zoneAssignments.filter((z) => z.assetId === assetId).sort((a, b) => b.startedAt.localeCompare(a.startedAt)),
          employees: state.employeeAssignments.filter((e) => e.assetId === assetId).sort((a, b) => b.startedAt.localeCompare(a.startedAt)),
        };
      },

      /** Offboarding helpers (spec 5): move every asset an employee holds. */
      bulkReassign(fromEmployeeId: string, toEmployeeId: string, reason: string) {
        return tx((d, rid) => {
          const actor = requireActor(d, userId);
          requireRole(actor, 'SUPER_ADMIN', 'ZONE_ADMIN');
          const from = d.users.find((u) => u.id === fromEmployeeId);
          if (!from || (actor.role === 'ZONE_ADMIN' && from.zoneId !== actor.zoneId)) throw notFound('User');
          const why = requireText(reason, 'Reason');
          const assets = activeAssetsOf(d, fromEmployeeId);
          for (const a of assets) {
            if (!canView(actor, a)) throw notFound('Asset');
            const za = activeZoneAssignment(d, a.id)!;
            requireAssignableEmployee(d, toEmployeeId, za.zoneId);
            const cur = activeEmployeeAssignment(d, a.id)!;
            closeEmployeeAssignment(d, actor, cur, why);
            const ea = openEmployeeAssignment(d, actor, a, za.id, toEmployeeId, 'REASSIGN', why);
            touch(a);
            audit(d, rid, actor, 'assignment.reassign', 'employee_assignment', ea.id, a.id, { employeeId: fromEmployeeId }, { employeeId: toEmployeeId, reason: why, bulk: true });
          }
          for (const l of openLeadsOf(d, fromEmployeeId)) {
            const to = d.users.find((u) => u.id === toEmployeeId);
            if (!to || to.zoneId !== l.zoneId) throw badRequest('EMPLOYEE_NOT_IN_ZONE', 'The new employee must be in the same zone as the leads.');
            moveLead(d, rid, actor, l, toEmployeeId, why);
          }
          return assets.length;
        });
      },

      bulkUnassign(fromEmployeeId: string, reason: string) {
        return tx((d, rid) => {
          const actor = requireActor(d, userId);
          requireRole(actor, 'SUPER_ADMIN', 'ZONE_ADMIN');
          const from = d.users.find((u) => u.id === fromEmployeeId);
          if (!from || (actor.role === 'ZONE_ADMIN' && from.zoneId !== actor.zoneId)) throw notFound('User');
          const why = requireText(reason, 'Reason');
          const assets = activeAssetsOf(d, fromEmployeeId);
          for (const a of assets) {
            const cur = activeEmployeeAssignment(d, a.id)!;
            closeEmployeeAssignment(d, actor, cur, why);
            a.currentEmployeeId = null;
            if (a.status !== 'CLOSED') a.status = 'IN_ZONE';
            touch(a);
            audit(d, rid, actor, 'assignment.unassign', 'employee_assignment', cur.id, a.id, { employeeId: fromEmployeeId }, { employeeId: null, reason: why, bulk: true });
          }
          for (const l of openLeadsOf(d, fromEmployeeId)) moveLead(d, rid, actor, l, null, why);
          return assets.length;
        });
      },

      // ---------- activities (spec 6) ----------
      listActivities(assetId: string): Activity[] {
        const actor = me();
        getVisibleAsset(state, actor, assetId);
        return state.activities.filter((x) => x.assetId === assetId).sort((a, b) => b.activityAt.localeCompare(a.activityAt));
      },

      addActivity(assetId: string, input: ActivityInput): Activity {
        return tx((d, rid) => {
          const actor = requireActor(d, userId);
          const a = getVisibleAsset(d, actor, assetId);
          assertWritable(actor, a);
          if (a.archivedAt) throw blocked('ASSET_ARCHIVED', 'Restore the asset first.');
          const subject = requireText(input.subject, 'Subject');
          const at = new Date(input.activityAt);
          if (Number.isNaN(at.getTime())) throw badRequest('VALIDATION_FAILED', 'Activity date is required.');
          if (
            input.status === 'COMPLETED' &&
            COMPLETED_TYPES.includes(input.activityType) &&
            at.getTime() > now().getTime() + COMPLETED_TYPES_MAX_FUTURE_MS
          )
            throw badRequest('DATE_TOO_FAR', 'A completed call, meeting, visit or email can’t be dated more than 7 days ahead.');
          const t = iso();
          const act: Activity = {
            id: nextId(d, 'act'),
            assetId: a.id,
            authorId: actor.id,
            activityType: input.activityType,
            subject,
            description: input.description?.trim() ?? '',
            activityAt: at.toISOString(),
            nextFollowUpAt: input.nextFollowUpAt ? new Date(input.nextFollowUpAt).toISOString() : null,
            followUpDoneAt: null,
            status: input.status,
            cancelledReason: null,
            zoneIdAtCreation: a.currentZoneId,
            authorZoneId: actor.zoneId,
            createdAt: t,
            updatedAt: t,
          };
          d.activities.push(act);
          audit(d, rid, actor, 'activity.create', 'activity', act.id, a.id, null, pick(act, ['activityType', 'subject', 'status']));
          return act;
        });
      },

      canEditActivity(activityId: string): boolean {
        const actor = me();
        const { act } = getVisibleActivity(state, actor, activityId);
        return (
          act.authorId === actor.id &&
          act.status !== 'CANCELLED' &&
          now().getTime() - new Date(act.createdAt).getTime() < ACTIVITY_EDIT_WINDOW_MS
        );
      },

      editActivity(activityId: string, patch: Partial<Pick<Activity, 'subject' | 'description' | 'activityAt' | 'nextFollowUpAt'>>) {
        return tx((d, rid) => {
          const actor = requireActor(d, userId);
          const { act, asset } = getVisibleActivity(d, actor, activityId);
          if (act.authorId !== actor.id) throw forbidden('You can only edit your own activities.');
          if (act.status === 'CANCELLED') throw blocked('ACTIVITY_CANCELLED', 'Cancelled activities can’t be edited.');
          if (now().getTime() - new Date(act.createdAt).getTime() >= ACTIVITY_EDIT_WINDOW_MS)
            throw blocked('EDIT_WINDOW_CLOSED', 'Activities are locked 24 hours after they are created.');
          const prev = pick(act, ['subject', 'description', 'activityAt', 'nextFollowUpAt']);
          if (patch.subject !== undefined) act.subject = requireText(patch.subject, 'Subject');
          if (patch.description !== undefined) act.description = patch.description.trim();
          if (patch.activityAt) act.activityAt = new Date(patch.activityAt).toISOString();
          if (patch.nextFollowUpAt !== undefined)
            act.nextFollowUpAt = patch.nextFollowUpAt ? new Date(patch.nextFollowUpAt).toISOString() : null;
          act.updatedAt = iso();
          // previous version kept in the audit log (D10)
          audit(d, rid, actor, 'activity.update', 'activity', act.id, asset.id, prev, pick(act, ['subject', 'description', 'activityAt', 'nextFollowUpAt']));
          return act;
        });
      },

      cancelActivity(activityId: string, reason: string) {
        return tx((d, rid) => {
          const actor = requireActor(d, userId);
          const { act, asset } = getVisibleActivity(d, actor, activityId);
          if (actor.role === 'EMPLOYEE' && act.authorId !== actor.id)
            throw forbidden('You can only cancel your own activities.');
          if (act.status === 'CANCELLED') throw blocked('ALREADY_CANCELLED', 'Already cancelled.');
          act.status = 'CANCELLED';
          act.cancelledReason = requireText(reason, 'Reason');
          act.updatedAt = iso();
          audit(d, rid, actor, 'activity.cancel', 'activity', act.id, asset.id, null, { reason: act.cancelledReason });
          return act;
        });
      },

      completeActivity(activityId: string) {
        return tx((d, rid) => {
          const actor = requireActor(d, userId);
          const { act, asset } = getVisibleActivity(d, actor, activityId);
          assertWritable(actor, asset);
          if (act.status === 'PLANNED') {
            act.status = 'COMPLETED';
            act.updatedAt = iso();
            audit(d, rid, actor, 'activity.complete', 'activity', act.id, asset.id, { status: 'PLANNED' }, { status: 'COMPLETED' });
            return act;
          }
          if (act.status === 'COMPLETED' && act.nextFollowUpAt && !act.followUpDoneAt) {
            act.followUpDoneAt = iso();
            const t = iso();
            const fu: Activity = {
              id: nextId(d, 'act'),
              assetId: asset.id,
              authorId: actor.id,
              activityType: 'FOLLOW_UP',
              subject: `Follow-up: ${act.subject}`,
              description: '',
              activityAt: t,
              nextFollowUpAt: null,
              followUpDoneAt: null,
              status: 'COMPLETED',
              cancelledReason: null,
              zoneIdAtCreation: asset.currentZoneId,
              authorZoneId: actor.zoneId,
              createdAt: t,
              updatedAt: t,
            };
            d.activities.push(fu);
            audit(d, rid, actor, 'activity.follow_up_done', 'activity', act.id, asset.id, null, { followUpActivityId: fu.id });
            return fu;
          }
          throw blocked('NOTHING_TO_COMPLETE', 'Nothing to complete on this activity.');
        });
      },

      followUps(): FollowUpItem[] {
        return followUpsFor(state, me());
      },

      /**
       * "My Activity History" (D3): the user's own activities on any asset,
       * metadata only. No description, no asset details, no documents.
       */
      myActivityHistory(): MyHistoryEntry[] {
        const actor = me();
        return state.activities
          .filter((x) => x.authorId === actor.id)
          .map((x) => {
            const asset = state.assets.find((a) => a.id === x.assetId)!;
            return {
              activityId: x.id,
              assetCode: asset.assetCode,
              assetId: canView(actor, asset) ? asset.id : null,
              activityType: x.activityType,
              subject: x.subject,
              activityAt: x.activityAt,
              status: x.status,
            };
          })
          .sort((a, b) => b.activityAt.localeCompare(a.activityAt));
      },

      // ---------- documents (spec 8.5) ----------
      listDocuments(assetId: string, includeArchived = false): DocumentMeta[] {
        const actor = me();
        getVisibleAsset(state, actor, assetId);
        return state.documents
          .filter((x) => x.assetId === assetId && (includeArchived || !x.archivedAt))
          .sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
      },

      uploadDocument(assetId: string, input: UploadInput): DocumentMeta {
        return tx((d, rid) => {
          const actor = requireActor(d, userId);
          const a = getVisibleAsset(d, actor, assetId);
          assertWritable(actor, a);
          const safeName = input.fileName.replace(/[^\w.\- ]+/g, '_').slice(0, 120);
          const ext = safeName.split('.').pop()?.toLowerCase() ?? '';
          if (!(ALLOWED_EXTENSIONS as readonly string[]).includes(ext))
            throw badRequest('FILE_TYPE_NOT_ALLOWED', 'Allowed: PDF, JPG, PNG, DOCX, XLSX.');
          if (input.size > MAX_UPLOAD_BYTES) throw badRequest('FILE_TOO_LARGE', 'Files can be at most 15 MB.');
          if (!magicBytesMatch(ext, input.head))
            throw badRequest('FILE_CONTENT_MISMATCH', 'The file’s content doesn’t match its extension.');
          const doc: DocumentMeta = {
            id: nextId(d, 'doc'),
            assetId: a.id,
            uploadedBy: actor.id,
            originalFileName: safeName,
            storageKey: `assets/${a.id}/${randomKey()}`,
            mimeType: input.mimeType || 'application/octet-stream',
            fileSize: input.size,
            category: input.category || 'General',
            scanStatus: 'SKIPPED', // scanning stubbed in the prototype (8.5)
            archivedAt: null,
            uploadedAt: iso(),
          };
          d.documents.push(doc);
          if (input.blob) objectStore.set(doc.storageKey, input.blob);
          audit(d, rid, actor, 'document.upload', 'document', doc.id, a.id, null, pick(doc, ['originalFileName', 'fileSize', 'category']));
          return doc;
        });
      },

      /** Issues a 60-second signed URL after an access check; every issue is audited. */
      getDownloadUrl(docId: string): { url: string; expiresAt: string } {
        return tx((d, rid) => {
          const actor = requireActor(d, userId);
          const { doc, asset } = getVisibleDocument(d, actor, docId);
          if (doc.archivedAt) throw notFound('Document');
          if (doc.scanStatus !== 'CLEAN' && doc.scanStatus !== 'SKIPPED')
            throw blocked('SCAN_PENDING', 'This file is still being scanned and can’t be downloaded yet.');
          const token = randomKey();
          const expiresAt = now().getTime() + SIGNED_URL_TTL_MS;
          signedUrls.set(token, { docId: doc.id, expiresAt });
          audit(d, rid, actor, 'document.download', 'document', doc.id, asset.id, null, { fileName: doc.originalFileName });
          return { url: `signed://${doc.storageKey}?token=${token}`, expiresAt: new Date(expiresAt).toISOString() };
        });
      },

      archiveDocument(docId: string) {
        return tx((d, rid) => {
          const actor = requireActor(d, userId);
          const { doc, asset } = getVisibleDocument(d, actor, docId);
          const own = doc.uploadedBy === actor.id;
          if (actor.role === 'EMPLOYEE') {
            if (!own) throw forbidden('You can only remove your own uploads.');
            if (now().getTime() - new Date(doc.uploadedAt).getTime() > DOCUMENT_ARCHIVE_WINDOW_MS)
              throw blocked('ARCHIVE_WINDOW_CLOSED', 'Uploads can only be removed within 24 hours.');
          }
          if (actor.role === 'ZONE_ADMIN' && !own && !hasFlag(actor, 'document.archive_any'))
            throw forbidden('You can only remove your own uploads.');
          doc.archivedAt = iso();
          audit(d, rid, actor, 'document.archive', 'document', doc.id, asset.id, null, null);
          return doc;
        });
      },

      // ---------- dashboards ----------
      dashboard() {
        const actor = me();
        const assets = scopedAssets(state, actor).filter((a) => !a.archivedAt);
        const byStatus: Partial<Record<AssetStatus, number>> = {};
        for (const a of assets) byStatus[a.status] = (byStatus[a.status] ?? 0) + 1;
        const fus = followUpsFor(state, actor);
        const assetIds = new Set(assets.map((a) => a.id));
        const recentActivity = state.activities
          .filter((x) => assetIds.has(x.assetId))
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .slice(0, 6);
        const base = {
          total: assets.length,
          byStatus,
          overdue: fus.filter((f) => f.bucket === 'overdue').length,
          dueToday: fus.filter((f) => f.bucket === 'today').length,
          upcoming: fus.filter((f) => f.bucket === 'upcoming').length,
          recentActivity,
        };
        if (actor.role === 'SUPER_ADMIN') {
          const zones = state.zones.map((z) => ({
            zone: z,
            count: assets.filter((a) => a.currentZoneId === z.id).length,
            admin: state.users.find((u) => u.role === 'ZONE_ADMIN' && u.status === 'ACTIVE' && u.zoneId === z.id) ?? null,
          }));
          return {
            ...base,
            role: 'SUPER_ADMIN' as const,
            unassigned: assets.filter((a) => a.status === 'NEW').length,
            employees: state.users.filter((u) => u.role === 'EMPLOYEE' && u.status === 'ACTIVE').length,
            activeAssignments: state.employeeAssignments.filter((e) => e.endedAt === null).length,
            zones,
            zonesWithoutAdmin: zones.filter((z) => z.zone.status === 'ACTIVE' && !z.admin).map((z) => z.zone),
            recentTransfers: state.auditLogs.filter((l) => l.action === 'assignment.transfer').slice(-5).reverse(),
          };
        }
        if (actor.role === 'ZONE_ADMIN') {
          const employees = state.users
            .filter((u) => u.role === 'EMPLOYEE' && u.status === 'ACTIVE' && u.zoneId === actor.zoneId)
            .map((u) => ({ user: u, count: assets.filter((a) => a.currentEmployeeId === u.id).length }));
          return {
            ...base,
            role: 'ZONE_ADMIN' as const,
            pool: assets.filter((a) => !a.currentEmployeeId).length,
            assigned: assets.filter((a) => a.currentEmployeeId).length,
            employees,
          };
        }
        return {
          ...base,
          role: 'EMPLOYEE' as const,
          recentlyUpdated: [...assets].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 5),
        };
      },

      // ---------- users (Super Admin) ----------
      listUsers(): User[] {
        const actor = me();
        requireRole(actor, 'SUPER_ADMIN');
        return state.users;
      },

      userActiveAssets(targetId: string): Asset[] {
        const actor = me();
        requireRole(actor, 'SUPER_ADMIN', 'ZONE_ADMIN');
        return activeAssetsOf(state, targetId).filter((a) => canView(actor, a));
      },

      createUser(input: CreateUserInput): User {
        return tx((d, rid) => {
          const actor = requireActor(d, userId);
          requireRole(actor, 'SUPER_ADMIN');
          const email = requireText(input.email, 'Email').toLowerCase();
          if (d.users.some((u) => u.email.toLowerCase() === email)) throw badRequest('EMAIL_TAKEN', 'That email is already used.');
          if (input.role !== 'SUPER_ADMIN' && !input.zoneId) throw badRequest('ZONE_REQUIRED', 'Pick a zone.');
          if (input.role === 'ZONE_ADMIN')
            throw badRequest('USE_ZONE_ADMIN_ACTION', 'Create the user as an employee, then make them Zone Admin from the Zones page.');
          if (input.zoneId) requireActiveZone(d, input.zoneId);
          const count = d.users.length + 1;
          const u: User = {
            id: nextId(d, 'usr'),
            employeeCode: `EMP-${String(1000 + count)}`,
            fullName: requireText(input.fullName, 'Full name'),
            email,
            phone: input.phone.trim(),
            role: input.role,
            zoneId: input.role === 'SUPER_ADMIN' ? null : input.zoneId,
            designation: input.designation.trim(),
            department: input.department.trim(),
            status: 'INVITED',
            permissionFlags: {},
            lastLoginAt: null,
            createdAt: iso(),
          };
          d.users.push(u);
          audit(d, rid, actor, 'user.create', 'user', u.id, null, null, pick(u, ['fullName', 'email', 'role', 'zoneId']));
          audit(d, rid, actor, 'user.invitation_sent', 'user', u.id, null, null, { email: u.email, note: 'Email not sent in prototype' });
          return u;
        });
      },

      setUserStatus(targetId: string, status: UserStatus, opts2: { replacementAdminId?: string; acceptNoAdmin?: boolean } = {}) {
        return tx((d, rid) => {
          const actor = requireActor(d, userId);
          requireRole(actor, 'SUPER_ADMIN');
          const u = d.users.find((x) => x.id === targetId);
          if (!u) throw notFound('User');
          const prev = { status: u.status };
          if (status === 'INACTIVE' || status === 'LOCKED') {
            if (u.role === 'SUPER_ADMIN' && u.status === 'ACTIVE' && activeSuperAdmins(d).length <= 2)
              throw blocked('LAST_SUPER_ADMINS', 'At least two active Super Admins are required.');
            const held = activeAssetsOf(d, u.id);
            if (held.length)
              throw blocked('HAS_ACTIVE_ASSIGNMENTS', `${u.fullName} still holds ${held.length} asset(s). Reassign or return them to the zone pool first.`, held.map((a) => a.assetCode));
            const leads = openLeadsOf(d, u.id);
            if (leads.length)
              throw blocked('HAS_OPEN_LEADS', `${u.fullName} still has ${leads.length} open lead(s). Reassign them on the Leads page first.`, leads.map((l) => l.leadCode));
            if (u.role === 'ZONE_ADMIN' && u.status === 'ACTIVE') {
              if (opts2.replacementAdminId) {
                u.status = status;
                promoteToAdmin(d, rid, actor, opts2.replacementAdminId, u.zoneId!);
              } else if (!opts2.acceptNoAdmin) {
                throw blocked('ZONE_ADMIN_REPLACEMENT_REQUIRED', 'Name a replacement Zone Admin, or confirm the zone will have no admin.');
              }
            }
          }
          u.status = status;
          audit(d, rid, actor, 'user.status_change', 'user', u.id, null, prev, { status, sessionsRevoked: status !== 'ACTIVE' });
          return u;
        });
      },

      setPermissions(targetId: string, flags: PermissionFlags) {
        return tx((d, rid) => {
          const actor = requireActor(d, userId);
          requireRole(actor, 'SUPER_ADMIN');
          const u = d.users.find((x) => x.id === targetId);
          if (!u) throw notFound('User');
          const prev = { ...u.permissionFlags };
          u.permissionFlags = { ...flags };
          audit(d, rid, actor, 'user.permissions_change', 'user', u.id, null, prev, { ...flags });
          return u;
        });
      },

      moveUserZone(targetId: string, zoneId: string) {
        return tx((d, rid) => {
          const actor = requireActor(d, userId);
          requireRole(actor, 'SUPER_ADMIN');
          const u = d.users.find((x) => x.id === targetId);
          if (!u) throw notFound('User');
          if (u.role !== 'EMPLOYEE') throw blocked('NOT_EMPLOYEE', 'Only employees can move zones this way.');
          requireActiveZone(d, zoneId);
          const held = activeAssetsOf(d, u.id);
          if (held.length)
            throw blocked('HAS_ACTIVE_ASSIGNMENTS', `${u.fullName} still holds ${held.length} asset(s). Reassign or return them first.`);
          if (openLeadsOf(d, u.id).length)
            throw blocked('HAS_OPEN_LEADS', `${u.fullName} still has open leads. Reassign them on the Leads page first.`);
          const prev = { zoneId: u.zoneId };
          u.zoneId = zoneId;
          audit(d, rid, actor, 'user.zone_change', 'user', u.id, null, prev, { zoneId });
          return u;
        });
      },

      // ---------- zones ----------
      zoneStats() {
        const actor = me();
        requireRole(actor, 'SUPER_ADMIN');
        return state.zones.map((z) => ({
          zone: z,
          assets: state.assets.filter((a) => a.currentZoneId === z.id && !a.archivedAt).length,
          employees: state.users.filter((u) => u.zoneId === z.id && u.role === 'EMPLOYEE' && u.status === 'ACTIVE').length,
          admin: state.users.find((u) => u.zoneId === z.id && u.role === 'ZONE_ADMIN' && u.status === 'ACTIVE') ?? null,
        }));
      },

      createZone(input: { name: string; code: string; description: string }) {
        return tx((d, rid) => {
          const actor = requireActor(d, userId);
          requireRole(actor, 'SUPER_ADMIN');
          const name = requireText(input.name, 'Zone name');
          const code = requireText(input.code, 'Zone code').toUpperCase();
          if (d.zones.some((z) => z.name.toLowerCase() === name.toLowerCase() || z.code === code))
            throw badRequest('ZONE_EXISTS', 'A zone with that name or code exists.');
          const z: Zone = { id: nextId(d, 'zon'), name, code, description: input.description.trim(), status: 'ACTIVE', createdAt: iso() };
          d.zones.push(z);
          audit(d, rid, actor, 'zone.create', 'zone', z.id, null, null, { name, code });
          return z;
        });
      },

      setZoneStatus(zoneId: string, status: Zone['status']) {
        return tx((d, rid) => {
          const actor = requireActor(d, userId);
          requireRole(actor, 'SUPER_ADMIN');
          const z = d.zones.find((x) => x.id === zoneId);
          if (!z) throw notFound('Zone');
          if (status === 'INACTIVE') {
            const assets = d.assets.filter((a) => a.currentZoneId === zoneId).length;
            const people = d.users.filter((u) => u.zoneId === zoneId && u.status === 'ACTIVE' && u.role === 'EMPLOYEE').length;
            if (assets || people)
              throw blocked('ZONE_NOT_EMPTY', `Zone still has ${assets} asset(s) and ${people} active employee(s). Move them first.`);
          }
          const prev = { status: z.status };
          z.status = status;
          audit(d, rid, actor, 'zone.status_change', 'zone', z.id, null, prev, { status });
          return z;
        });
      },

      /** PUT /zones/:id/admin — promote an employee of the zone; demote the current admin. */
      setZoneAdmin(zoneId: string, newAdminId: string) {
        return tx((d, rid) => {
          const actor = requireActor(d, userId);
          requireRole(actor, 'SUPER_ADMIN');
          if (!d.zones.some((z) => z.id === zoneId)) throw notFound('Zone');
          const current = d.users.find((u) => u.zoneId === zoneId && u.role === 'ZONE_ADMIN' && u.status === 'ACTIVE');
          if (current) {
            current.role = 'EMPLOYEE';
            audit(d, rid, actor, 'user.role_change', 'user', current.id, null, { role: 'ZONE_ADMIN' }, { role: 'EMPLOYEE' });
          }
          promoteToAdmin(d, rid, actor, newAdminId, zoneId);
          return d.users.find((u) => u.id === newAdminId)!;
        });
      },

      // ---------- lead conversion (Phase 5) ----------
      /**
       * Turns a qualified lead into an asset in one transaction: creates the
       * asset, assigns the lead's zone and employee, links both records and
       * audits both. Super Admin, or the lead's Zone Admin.
       */
      convertLead(
        leadId: string,
        input: { assetTypeId: string; assetName: string; address: string; city: string; state: string; postalCode: string; note?: string },
        expectedVersion: number,
        testOpts: { failAt?: 'after_asset' | 'after_zone' | 'after_employee' } = {},
      ): { asset: Asset; leadId: string } {
        return tx((d, rid) => {
          const actor = requireActor(d, userId);
          const lead = d.leads.find((l) => l.id === leadId);
          if (!lead || !canViewLead(actor, lead)) throw notFound('Lead');
          if (actor.role === 'EMPLOYEE') throw forbidden('Ask your Zone Admin to convert this lead.');
          if (lead.version !== expectedVersion) throw conflict('This lead was changed by someone else. Refresh and try again.');
          if (!['QUALIFIED', 'VISIT_DONE', 'NEGOTIATION'].includes(lead.status))
            throw blocked('LEAD_NOT_READY', 'Only qualified leads (qualified, visit done or negotiation) can be converted.');
          if (!lead.assigneeId || !lead.zoneId) throw blocked('LEAD_UNASSIGNED', 'Assign the lead to an employee first.');
          if (!d.assetTypes.some((t) => t.id === input.assetTypeId && t.active)) throw badRequest('INVALID_TYPE', 'Pick an asset type.');
          requireAssignableEmployee(d, lead.assigneeId, lead.zoneId);
          requireActiveZone(d, lead.zoneId);

          d.seq.asset += 1;
          const t = iso();
          const asset: Asset = {
            id: nextId(d, 'ast'),
            assetCode: `AST-${now().getFullYear()}-${String(d.seq.asset).padStart(6, '0')}`,
            assetTypeId: input.assetTypeId,
            assetName: requireText(input.assetName, 'Asset name'),
            description: [`Converted from lead ${lead.leadCode}.`, input.note?.trim()].filter(Boolean).join(' '),
            ownerName: lead.name,
            ownerContact: lead.phone,
            ownerEmail: lead.email,
            address: requireText(input.address, 'Address'),
            city: requireText(input.city, 'City'),
            state: requireText(input.state, 'State'),
            postalCode: requireText(input.postalCode, 'PIN code'),
            status: 'NEW',
            statusReason: null,
            currentZoneId: null,
            currentEmployeeId: null,
            version: 1,
            archivedAt: null,
            createdBy: actor.id,
            createdAt: t,
            updatedAt: t,
            sourceLeadId: lead.id,
          };
          d.assets.push(asset);
          audit(d, rid, actor, 'asset.create', 'asset', asset.id, asset.id, null, { assetCode: asset.assetCode, assetName: asset.assetName, fromLead: lead.leadCode });
          if (testOpts.failAt === 'after_asset') throw new Error('Simulated failure mid-conversion');

          const za = openZoneAssignment(d, actor, asset, lead.zoneId, `Converted from lead ${lead.leadCode}`);
          asset.status = 'IN_ZONE';
          audit(d, rid, actor, 'assignment.zone_assign', 'zone_assignment', za.id, asset.id, null, { zoneId: lead.zoneId });
          if (testOpts.failAt === 'after_zone') throw new Error('Simulated failure mid-conversion');

          const ea = openEmployeeAssignment(d, actor, asset, za.id, lead.assigneeId, 'ASSIGN', `Converted from lead ${lead.leadCode}`);
          asset.status = 'ASSIGNED';
          audit(d, rid, actor, 'assignment.assign', 'employee_assignment', ea.id, asset.id, null, { employeeId: lead.assigneeId, status: 'ASSIGNED' });
          if (testOpts.failAt === 'after_employee') throw new Error('Simulated failure mid-conversion');

          const from = lead.status;
          lead.status = 'CONVERTED';
          lead.convertedAssetId = asset.id;
          lead.convertedAt = t;
          lead.nextFollowUpAt = null;
          lead.nextFollowUpNote = '';
          lead.version += 1;
          lead.updatedAt = t;
          lead.lastActivityAt = t;
          d.leadEvents.push({ id: nextId(d, 'lev'), leadId: lead.id, type: 'STATUS', authorId: actor.id, at: t, data: { from, to: 'CONVERTED', reason: '' } });
          d.leadEvents.push({ id: nextId(d, 'lev'), leadId: lead.id, type: 'CONVERTED', authorId: actor.id, at: t, data: { assetId: asset.id, assetCode: asset.assetCode } });
          audit(d, rid, actor, 'lead.convert', 'lead', lead.id, asset.id, { status: from }, { status: 'CONVERTED', assetCode: asset.assetCode });
          return { asset, leadId: lead.id };
        });
      },

      // ---------- lead reports + campaign spend (Phase 5) ----------
      leadReport(days: number | null) {
        const actor = me();
        return buildLeadReport(state, actor, now().getTime(), days);
      },

      campaignSpend(month: string) {
        const actor = me();
        requireRole(actor, 'SUPER_ADMIN');
        return state.campaignSpend.filter((c) => c.month === month);
      },

      setCampaignSpend(month: string, amounts: Partial<Record<LeadSource, number>>) {
        return tx((d, rid) => {
          const actor = requireActor(d, userId);
          requireRole(actor, 'SUPER_ADMIN');
          if (!/^\d{4}-\d{2}$/.test(month)) throw badRequest('INVALID_MONTH', 'Pick a month.');
          const prev: Record<string, unknown> = {};
          const next: Record<string, unknown> = {};
          for (const [source, raw] of Object.entries(amounts) as [LeadSource, number][]) {
            const amount = Math.round(Number(raw) || 0);
            if (amount < 0) throw badRequest('INVALID_AMOUNT', 'Spend can’t be negative.');
            const existing = d.campaignSpend.find((c) => c.month === month && c.source === source);
            if ((existing?.amount ?? 0) === amount) continue;
            prev[source] = existing?.amount ?? 0;
            next[source] = amount;
            if (existing) {
              existing.amount = amount;
              existing.enteredBy = actor.id;
              existing.updatedAt = iso();
            } else {
              d.campaignSpend.push({ id: nextId(d, 'spd'), source, month, amount, enteredBy: actor.id, updatedAt: iso() });
            }
          }
          if (Object.keys(next).length) audit(d, rid, actor, 'spend.update', 'campaign_spend', month, null, prev, next);
          return d.campaignSpend.filter((c) => c.month === month);
        });
      },

      // ---------- audit ----------
      auditLogs(filter: { action?: string; userId?: string; q?: string } = {}): AuditLog[] {
        const actor = me();
        requireRole(actor, 'SUPER_ADMIN', 'ZONE_ADMIN');
        let logs = state.auditLogs;
        if (actor.role === 'ZONE_ADMIN') {
          // D9: assignment/activity/document events for assets currently in their zone only
          const zoneAssets = new Set(scopedAssets(state, actor).map((a) => a.id));
          logs = logs.filter(
            (l) => l.assetId && zoneAssets.has(l.assetId) && /^(asset|assignment|activity|document)\./.test(l.action),
          );
        }
        const q = filter.q?.trim().toLowerCase();
        return logs
          .filter((l) => !filter.action || l.action.startsWith(filter.action))
          .filter((l) => !filter.userId || l.userId === filter.userId)
          .filter((l) => !q || JSON.stringify(l).toLowerCase().includes(q))
          .slice()
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id);
      },
    };
    return { ...core, ...leadModule.forUser(userId), ...fieldModule.forUser(userId) };
  }

  /** Offboarding: move an open lead to another employee or to its zone pool. */
  function moveLead(d: DbState, rid: string, actor: User, l: Lead, toEmployeeId: string | null, reason: string) {
    const from = l.assigneeId;
    l.assigneeId = toEmployeeId;
    l.version += 1;
    l.updatedAt = iso();
    d.leadEvents.push({
      id: nextId(d, 'lev'),
      leadId: l.id,
      type: toEmployeeId ? 'REASSIGNED' : 'MOVED_TO_POOL',
      authorId: actor.id,
      at: iso(),
      data: { employeeId: toEmployeeId, fromEmployeeId: from, zoneId: l.zoneId, reason, bulk: true },
    });
    audit(d, rid, actor, toEmployeeId ? 'lead.reassign' : 'lead.move_to_pool', 'lead', l.id, null, { employeeId: from }, { employeeId: toEmployeeId, reason, bulk: true });
  }

  function promoteToAdmin(d: DbState, rid: string, actor: User, newAdminId: string, zoneId: string) {
    const u = d.users.find((x) => x.id === newAdminId);
    if (!u || u.status !== 'ACTIVE' || u.zoneId !== zoneId || u.role !== 'EMPLOYEE')
      throw badRequest('INVALID_ADMIN', 'Pick an active employee of this zone.');
    if (activeAssetsOf(d, u.id).length)
      throw blocked('HAS_ACTIVE_ASSIGNMENTS', 'A Zone Admin can’t hold assets. Reassign their assets first.');
    if (openLeadsOf(d, u.id).length)
      throw blocked('HAS_OPEN_LEADS', 'A Zone Admin can’t hold leads. Reassign their open leads first.');
    u.role = 'ZONE_ADMIN';
    audit(d, rid, actor, 'user.role_change', 'user', u.id, null, { role: 'EMPLOYEE' }, { role: 'ZONE_ADMIN', zoneId });
  }

  return {
    forUser,
    /** Integration entry point for leads (portal/webhook). */
    ingestLead: leadModule.ingest,
    getState: () => state,
    subscribe(l: () => void) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    replaceState(next: DbState) {
      state = next;
      signedUrls.clear();
      emit();
    },
    /** Prototype "login": no passwords. Records the login in the audit log. */
    login(userId: string) {
      return tx((d, rid) => {
        const u = d.users.find((x) => x.id === userId);
        if (!u || u.status !== 'ACTIVE') {
          audit(d, rid, null, 'auth.login_failed', 'user', userId, null, null, null);
          throw unauthorized('Sign-in failed. Check your details or ask an administrator.');
        }
        u.lastLoginAt = iso();
        audit(d, rid, u, 'auth.login', 'user', u.id, null, null, null);
        return u;
      });
    },
    /** Resolves a signed URL. Checks the token and its expiry, like Spaces would. */
    resolveSignedUrl(url: string): { doc: DocumentMeta; blob: Blob } {
      const token = new URL(url.replace('signed://', 'https://signed.local/')).searchParams.get('token') ?? '';
      const entry = signedUrls.get(token);
      if (!entry) throw new AppError(403, 'SIGNATURE_INVALID', 'This link is not valid.');
      if (now().getTime() > entry.expiresAt) throw new AppError(403, 'URL_EXPIRED', 'This link has expired. Request a new one.');
      const doc = state.documents.find((x) => x.id === entry.docId)!;
      const blob = objectStore.get(doc.storageKey) ?? samplePdf(doc.originalFileName);
      return { doc, blob };
    },
    checkConstraints: () => checkConstraints(state),
  };
}

export { istDayStart } from './time';

/** Minimal valid PDF used for seeded documents and uploads lost on reload. */
function samplePdf(title: string): Blob {
  const text = `Prototype sample document: ${title}`.replace(/[()\\]/g, '');
  const stream = `BT /F1 14 Tf 72 720 Td (${text}) Tj ET`;
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) out += `${String(off).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new Blob([out], { type: 'application/pdf' });
}
