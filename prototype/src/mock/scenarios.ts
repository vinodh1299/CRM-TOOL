/**
 * Access-control and transaction scenarios (spec 15.3 items 1-9, 11-13, 15,
 * plus the prototype exit criteria in 17). Shared by the Vitest suite
 * (`npm test`) and the in-app "Access tests" page, so stakeholders can watch
 * the same checks pass in the browser.
 *
 * Each scenario runs against a fresh copy of the seed data.
 */
import { createBackend, type Api, type Backend } from './backend';
import { AppError, isDenied } from './errors';
import { createSeed, DEMO_IDS } from './seed';
import type { Asset, Role } from './types';
import { buildXlsx } from '../lib/xlsx';

export interface Scenario {
  id: string;
  title: string;
  specRef: string;
  run: () => void;
}

class Clock {
  t: number;
  constructor(d: Date) {
    this.t = d.getTime();
  }
  now = () => new Date(this.t);
  advance(ms: number) {
    this.t += ms;
  }
}

let cachedSeed: { at: Date; state: ReturnType<typeof createSeed> } | null = null;

/** Fresh backend on a pristine copy of the seed (built once, cloned per check). */
function fresh() {
  cachedSeed ??= { at: new Date(), state: createSeed(new Date()) };
  const start = cachedSeed.at;
  const seed = structuredClone(cachedSeed.state);
  const clock = new Clock(start);
  const backend = createBackend(seed, { now: clock.now });
  return { backend, clock, as: (id: string) => backend.forUser(id) };
}

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

function expectDenied(fn: () => unknown, what: string) {
  try {
    fn();
  } catch (e) {
    if (isDenied(e)) return;
    throw new Error(`${what}: expected 403/404 but got ${e instanceof AppError ? `${e.statusCode} ${e.code}` : String(e)}`);
  }
  throw new Error(`${what}: expected to be denied, but it succeeded`);
}

function expectError(fn: () => unknown, code: string, what: string) {
  try {
    fn();
  } catch (e) {
    if (e instanceof AppError && e.code === code) return;
    throw new Error(`${what}: expected ${code} but got ${e instanceof AppError ? e.code : String(e)}`);
  }
  throw new Error(`${what}: expected ${code}, but it succeeded`);
}

/** An East asset held by Anil (u_e1), or assign one to him. */
function eastAssetOf(api: Api, b: Backend, empId: string): Asset {
  const held = b.forUser(empId).listAssets().filter((a) => a.status !== 'CLOSED');
  if (held.length) return held[0];
  const pool = api.listAssets({ status: 'IN_ZONE', zoneId: DEMO_IDS.zoneEast })[0];
  return api.assignEmployee(pool.id, empId, 'test', pool.version);
}

const [ANIL, DEEPA] = DEMO_IDS.east;
const [MEERA] = DEMO_IDS.west;

export const scenarios: Scenario[] = [
  {
    id: 'emp-cannot-see-others',
    title: 'Employee A cannot view Employee B’s asset (404)',
    specRef: '15.3 #1',
    run() {
      const { as } = fresh();
      const deepasAsset = as(DEEPA).listAssets()[0];
      assert(deepasAsset, 'seed: Deepa should hold an asset');
      expectDenied(() => as(ANIL).getAsset(deepasAsset.id), 'Anil opening Deepa’s asset');
      expectDenied(() => as(ANIL).listActivities(deepasAsset.id), 'Anil listing Deepa’s activities');
      expectDenied(() => as(ANIL).listDocuments(deepasAsset.id), 'Anil listing Deepa’s documents');
      assert(!as(ANIL).listAssets().some((a) => a.id === deepasAsset.id), 'Deepa’s asset leaked into Anil’s list');
    },
  },
  {
    id: 'reassign-revokes-access',
    title: 'After reassignment, A loses access at once but keeps own minimal history',
    specRef: '15.3 #2, D3',
    run() {
      const { as, backend } = fresh();
      const sa = as(DEMO_IDS.sa1);
      const asset = eastAssetOf(sa, backend, ANIL);
      as(ANIL).addActivity(asset.id, { activityType: 'CALL', subject: 'Anil’s private call', description: 'secret notes', activityAt: new Date().toISOString(), status: 'COMPLETED' });
      const cur = sa.getAsset(asset.id);
      as(DEMO_IDS.zaEast).reassign(asset.id, DEEPA, 'Leave cover', cur.version);
      expectDenied(() => as(ANIL).getAsset(asset.id), 'Anil opening asset after reassignment');
      expectDenied(() => as(ANIL).listActivities(asset.id), 'Anil listing activities after reassignment');
      const hist = as(ANIL).myActivityHistory().filter((h) => h.assetCode === cur.assetCode);
      assert(hist.length > 0, 'Anil’s own history entry is missing');
      assert(hist.every((h) => h.assetId === null), 'History still links to the asset');
      assert(hist.every((h) => !('description' in h)), 'History exposes description body');
    },
  },
  {
    id: 'new-holder-sees-history',
    title: 'New holder B gains access and sees all prior activities, labelled by author',
    specRef: '15.3 #3',
    run() {
      const { as, backend } = fresh();
      const sa = as(DEMO_IDS.sa1);
      const asset = eastAssetOf(sa, backend, ANIL);
      const before = as(ANIL).listActivities(asset.id);
      as(DEMO_IDS.zaEast).reassign(asset.id, DEEPA, 'Rebalance', sa.getAsset(asset.id).version);
      const deepaSees = as(DEEPA).listActivities(asset.id);
      assert(before.every((b) => deepaSees.some((d) => d.id === b.id)), 'Deepa is missing prior activities');
      assert(deepaSees.every((d) => d.authorId), 'Activities lack author');
    },
  },
  {
    id: 'transfer-moves-zone-scope',
    title: 'After a zone transfer, the old Zone Admin loses access and the new one gains it',
    specRef: '15.3 #4',
    run() {
      const { as, backend } = fresh();
      const sa = as(DEMO_IDS.sa1);
      const asset = eastAssetOf(sa, backend, ANIL);
      sa.transfer(asset.id, DEMO_IDS.zoneWest, MEERA, 'Jurisdiction', sa.getAsset(asset.id).version);
      expectDenied(() => as(DEMO_IDS.zaEast).getAsset(asset.id), 'East Zone Admin after transfer');
      expectDenied(() => as(ANIL).getAsset(asset.id), 'East employee after transfer');
      assert(as(DEMO_IDS.zaWest).getAsset(asset.id).id === asset.id, 'West Zone Admin cannot see transferred asset');
      assert(as(MEERA).getAsset(asset.id).id === asset.id, 'New West holder cannot see asset');
      assert(as(DEMO_IDS.zaWest).listActivities(asset.id).length > 0, 'West Zone Admin cannot see earlier history');
    },
  },
  {
    id: 'super-admin-retains',
    title: 'Super Admin keeps access through reassignment and transfer',
    specRef: '15.3 #5',
    run() {
      const { as, backend } = fresh();
      const sa = as(DEMO_IDS.sa2);
      const asset = eastAssetOf(sa, backend, ANIL);
      sa.reassign(asset.id, DEEPA, 'x', sa.getAsset(asset.id).version);
      sa.transfer(asset.id, DEMO_IDS.zoneWest, null, 'y', sa.getAsset(asset.id).version);
      assert(sa.getAsset(asset.id).currentZoneId === DEMO_IDS.zoneWest, 'Super Admin lost access');
      assert(sa.listAssets().length >= 20, 'Super Admin does not see all assets');
    },
  },
  {
    id: 'employee-cannot-assign',
    title: 'Employees cannot assign, reassign, unassign or transfer',
    specRef: '15.3 #6',
    run() {
      const { as, backend } = fresh();
      const asset = eastAssetOf(as(DEMO_IDS.sa1), backend, ANIL);
      const anil = as(ANIL);
      const v = asset.version;
      expectDenied(() => anil.reassign(asset.id, DEEPA, 'r', v), 'Employee reassign');
      expectDenied(() => anil.unassign(asset.id, 'r', v), 'Employee unassign');
      expectDenied(() => anil.transfer(asset.id, DEMO_IDS.zoneWest, null, 'r', v), 'Employee transfer');
      expectDenied(() => anil.assignZone(asset.id, DEMO_IDS.zoneWest, 'r', v), 'Employee assign zone');
      expectDenied(() => anil.bulkUnassign(ANIL, 'r'), 'Employee bulk unassign');
      expectDenied(() => anil.auditLogs(), 'Employee audit log');
    },
  },
  {
    id: 'history-preserved',
    title: 'Assignment history is preserved: closed rows keep end date, nothing deleted',
    specRef: '15.3 #7',
    run() {
      const { as, backend } = fresh();
      const sa = as(DEMO_IDS.sa1);
      const asset = eastAssetOf(sa, backend, ANIL);
      const before = sa.assignmentHistory(asset.id);
      sa.reassign(asset.id, DEEPA, 'r', sa.getAsset(asset.id).version);
      sa.transfer(asset.id, DEMO_IDS.zoneWest, MEERA, 't', sa.getAsset(asset.id).version);
      const after = sa.assignmentHistory(asset.id);
      assert(after.employees.length === before.employees.length + 2, 'Employee history rows missing');
      assert(after.zones.length === before.zones.length + 1, 'Zone history rows missing');
      assert(after.employees.filter((e) => e.status === 'ACTIVE').length === 1, 'Must be exactly one active employee assignment');
      assert(after.employees.filter((e) => e.status === 'CLOSED').every((e) => e.endedAt && e.endReason), 'Closed rows lack end date or reason');
      assert(backend.checkConstraints().length === 0, 'Constraints violated');
    },
  },
  {
    id: 'id-guessing-fails',
    title: 'Guessing document IDs, activity IDs or signed URLs from another scope fails',
    specRef: '15.3 #8',
    run() {
      const { as, backend } = fresh();
      const sa = as(DEMO_IDS.sa1);
      const westAsset = sa.listAssets({ zoneId: DEMO_IDS.zoneWest }).find((a) => sa.listDocuments(a.id).length && sa.listActivities(a.id).length);
      assert(westAsset, 'seed: need a West asset with a document and an activity');
      const doc = sa.listDocuments(westAsset.id)[0];
      const act = sa.listActivities(westAsset.id)[0];
      const anil = as(ANIL);
      const kavitha = as(DEMO_IDS.zaEast);
      expectDenied(() => anil.getDownloadUrl(doc.id), 'Employee guessing a document id');
      expectDenied(() => kavitha.getDownloadUrl(doc.id), 'Other Zone Admin guessing a document id');
      expectDenied(() => anil.editActivity(act.id, { subject: 'hacked' }), 'Editing another scope’s activity');
      expectDenied(() => anil.cancelActivity(act.id, 'x'), 'Cancelling another scope’s activity');
      expectDenied(() => kavitha.archiveDocument(doc.id), 'Archiving another scope’s document');
      let forged = false;
      try {
        backend.resolveSignedUrl(`signed://${doc.storageKey}?token=deadbeef`);
      } catch (e) {
        forged = e instanceof AppError && e.code === 'SIGNATURE_INVALID';
      }
      assert(forged, 'Forged signed URL was not rejected');
    },
  },
  {
    id: 'signed-url-expiry',
    title: 'Signed URLs expire after 60 s; URLs issued before reassignment die with the TTL',
    specRef: '15.3 #9',
    run() {
      const { as, backend, clock } = fresh();
      const sa = as(DEMO_IDS.sa1);
      const asset = eastAssetOf(sa, backend, ANIL);
      const doc = as(ANIL).uploadDocument(asset.id, { fileName: 'proof.pdf', mimeType: 'application/pdf', size: 1000, head: new Uint8Array([0x25, 0x50, 0x44, 0x46]), category: 'General' });
      const { url } = as(ANIL).getDownloadUrl(doc.id);
      assert(backend.resolveSignedUrl(url).doc.id === doc.id, 'Fresh URL should work');
      as(DEMO_IDS.zaEast).reassign(asset.id, DEEPA, 'r', sa.getAsset(asset.id).version);
      expectDenied(() => as(ANIL).getDownloadUrl(doc.id), 'Former holder requesting a new URL');
      clock.advance(61_000);
      expectError(() => backend.resolveSignedUrl(url), 'URL_EXPIRED', 'Expired URL');
    },
  },
  {
    id: 'cross-zone-assign-rejected',
    title: 'Assigning an employee from another zone is rejected',
    specRef: '15.3 #11',
    run() {
      const { as } = fresh();
      const sa = as(DEMO_IDS.sa1);
      const pool = sa.listAssets({ status: 'IN_ZONE', zoneId: DEMO_IDS.zoneEast })[0];
      expectError(() => sa.assignEmployee(pool.id, MEERA, '', pool.version), 'EMPLOYEE_NOT_IN_ZONE', 'Super Admin cross-zone assign');
      const held = sa.listAssets({ zoneId: DEMO_IDS.zoneEast, employeeId: ANIL })[0];
      expectError(() => sa.reassign(held.id, MEERA, 'r', held.version), 'EMPLOYEE_NOT_IN_ZONE', 'Cross-zone reassign');
      expectError(() => sa.transfer(held.id, DEMO_IDS.zoneWest, DEEPA, 'r', held.version), 'EMPLOYEE_NOT_IN_ZONE', 'Transfer to employee outside destination zone');
    },
  },
  {
    id: 'zone-admin-register-flag',
    title: 'Zone Admin without “asset.register” cannot register; with it, the asset lands in their zone',
    specRef: '15.3 #12, D4',
    run() {
      const { as } = fresh();
      const input = { assetTypeId: 'at_property', assetName: 'Test', ownerName: 'O', ownerContact: '+91 90000 00000', address: 'A', city: 'Bengaluru', state: 'Karnataka', postalCode: '560001' };
      expectDenied(() => as(DEMO_IDS.zaWest).registerAsset(input), 'West Zone Admin without flag');
      expectDenied(() => as(ANIL).registerAsset(input), 'Employee registering');
      const { asset } = as(DEMO_IDS.zaEast).registerAsset(input);
      assert(asset.currentZoneId === DEMO_IDS.zoneEast && asset.status === 'IN_ZONE', 'Flagged Zone Admin’s asset not auto-zoned');
      assert(/^AST-\d{4}-\d{6}$/.test(asset.assetCode), 'Asset code format wrong');
    },
  },
  {
    id: 'last-super-admins',
    title: 'Super Admins cannot drop below two active',
    specRef: '15.3 #13, 5',
    run() {
      const { as } = fresh();
      expectError(() => as(DEMO_IDS.sa1).setUserStatus(DEMO_IDS.sa2, 'INACTIVE'), 'LAST_SUPER_ADMINS', 'Deactivating one of two Super Admins');
    },
  },
  {
    id: 'offboarding-blocked',
    title: 'Deactivating an employee who holds assets is blocked until they are moved',
    specRef: '5, D8',
    run() {
      const { as } = fresh();
      const sa = as(DEMO_IDS.sa1);
      expectError(() => sa.setUserStatus(ANIL, 'INACTIVE'), 'HAS_ACTIVE_ASSIGNMENTS', 'Deactivating Anil');
      sa.bulkReassign(ANIL, DEEPA, 'Leaving the company');
      sa.setUserStatus(ANIL, 'INACTIVE');
      expectError(() => as(ANIL).listAssets(), 'UNAUTHENTICATED', 'Inactive user still has a session');
      expectError(() => sa.setUserStatus(DEMO_IDS.zaEast, 'INACTIVE'), 'ZONE_ADMIN_REPLACEMENT_REQUIRED', 'Deactivating Zone Admin without replacement');
    },
  },
  {
    id: 'transfer-atomic',
    title: 'A transfer that fails half-way leaves the data unchanged',
    specRef: '15.2, 17 exit criteria',
    run() {
      const { as, backend } = fresh();
      const sa = as(DEMO_IDS.sa1);
      const asset = eastAssetOf(sa, backend, ANIL);
      for (const failAt of ['after_close_employee', 'after_close_zone', 'after_open_zone'] as const) {
        const before = JSON.stringify(backend.getState());
        let threw = false;
        try {
          sa.transfer(asset.id, DEMO_IDS.zoneWest, MEERA, 'r', sa.getAsset(asset.id).version, { failAt });
        } catch {
          threw = true;
        }
        assert(threw, `Simulated failure at ${failAt} did not throw`);
        assert(JSON.stringify(backend.getState()) === before, `Data changed after failure at ${failAt}`);
      }
      assert(as(ANIL).getAsset(asset.id).currentEmployeeId === ANIL, 'Anil lost the asset');
    },
  },
  {
    id: 'concurrent-reassign',
    title: 'Two simultaneous reassignments: one succeeds, the other gets a clean conflict',
    specRef: '4.8, 17 exit criteria',
    run() {
      const { as, backend } = fresh();
      const sa = as(DEMO_IDS.sa1);
      const asset = eastAssetOf(sa, backend, ANIL);
      const seenVersion = asset.version; // both admins loaded the same page
      as(DEMO_IDS.zaEast).reassign(asset.id, DEEPA, 'Admin 1', seenVersion);
      expectError(() => sa.reassign(asset.id, DEMO_IDS.east[2], 'Admin 2', seenVersion), 'VERSION_CONFLICT', 'Second reassignment');
      assert(sa.getAsset(asset.id).currentEmployeeId === DEEPA, 'Wrong winner');
    },
  },
  {
    id: 'db-constraints',
    title: 'Database constraints reject a second active assignment or second Zone Admin',
    specRef: '7.3',
    run() {
      const { backend } = fresh();
      const s = structuredClone(backend.getState());
      const ea = s.employeeAssignments.find((e) => e.status === 'ACTIVE')!;
      s.employeeAssignments.push({ ...ea, id: 'dup' });
      const u = s.users.find((x) => x.id === DEMO_IDS.east[2])!;
      u.role = 'ZONE_ADMIN';
      const b2 = createBackend(s);
      const v = b2.checkConstraints().join(' ');
      assert(v.includes('uq_asset_active_employee'), 'Duplicate active assignment not caught');
      assert(v.includes('uq_zone_active_admin'), 'Second active Zone Admin not caught');
    },
  },
  {
    id: 'permission-matrix',
    title: 'Every role × every action matches the permission matrix (direct API calls)',
    specRef: '15.3 #15, 3.2',
    run() {
      type Op = { name: string; allowed: Role[]; run: (api: Api, ctx: Ctx) => unknown };
      type Ctx = { held: Asset; pool: Asset; newAsset: Asset };
      const actorFor: Record<Role, string> = { SUPER_ADMIN: DEMO_IDS.sa1, ZONE_ADMIN: DEMO_IDS.zaEast, EMPLOYEE: ANIL };
      const ops: Op[] = [
        { name: 'list users', allowed: ['SUPER_ADMIN'], run: (a) => a.listUsers() },
        { name: 'create user', allowed: ['SUPER_ADMIN'], run: (a) => a.createUser({ fullName: 'N', email: `n${Math.random()}@x.in`, phone: '', role: 'EMPLOYEE', zoneId: DEMO_IDS.zoneEast, designation: '', department: '' }) },
        { name: 'create zone', allowed: ['SUPER_ADMIN'], run: (a) => a.createZone({ name: 'North', code: 'NZ', description: '' }) },
        { name: 'set permission flags', allowed: ['SUPER_ADMIN'], run: (a) => a.setPermissions(DEMO_IDS.zaWest, { 'asset.register': true }) },
        { name: 'set zone admin', allowed: ['SUPER_ADMIN'], run: (a) => a.setZoneAdmin(DEMO_IDS.zoneWest, DEMO_IDS.west[2]) },
        { name: 'assign asset to zone', allowed: ['SUPER_ADMIN'], run: (a, c) => a.assignZone(c.newAsset.id, DEMO_IDS.zoneEast, 'r', c.newAsset.version) },
        { name: 'transfer between zones', allowed: ['SUPER_ADMIN'], run: (a, c) => a.transfer(c.held.id, DEMO_IDS.zoneWest, null, 'r', c.held.version) },
        { name: 'assign employee', allowed: ['SUPER_ADMIN', 'ZONE_ADMIN'], run: (a, c) => a.assignEmployee(c.pool.id, DEEPA, '', c.pool.version) },
        { name: 'reassign employee', allowed: ['SUPER_ADMIN', 'ZONE_ADMIN'], run: (a, c) => a.reassign(c.held.id, DEEPA, 'r', c.held.version) },
        { name: 'unassign employee', allowed: ['SUPER_ADMIN', 'ZONE_ADMIN'], run: (a, c) => a.unassign(c.held.id, 'r', c.held.version) },
        { name: 'edit asset core data', allowed: ['SUPER_ADMIN'], run: (a, c) => a.updateAsset(c.held.id, { assetName: 'Renamed' }, c.held.version) },
        { name: 'archive asset', allowed: ['SUPER_ADMIN'], run: (a, c) => a.archiveAsset(c.pool.id, 'r', c.pool.version) },
        { name: 'update work status', allowed: ['SUPER_ADMIN', 'ZONE_ADMIN', 'EMPLOYEE'], run: (a, c) => a.changeStatus(c.held.id, a.allowedTransitions(c.held.id)[0], 'reason', c.held.version) },
        { name: 'add activity', allowed: ['SUPER_ADMIN', 'ZONE_ADMIN', 'EMPLOYEE'], run: (a, c) => a.addActivity(c.held.id, { activityType: 'NOTE', subject: 's', activityAt: new Date().toISOString(), status: 'COMPLETED' }) },
        { name: 'upload document', allowed: ['SUPER_ADMIN', 'ZONE_ADMIN', 'EMPLOYEE'], run: (a, c) => a.uploadDocument(c.held.id, { fileName: 'a.png', mimeType: 'image/png', size: 10, head: new Uint8Array([0x89, 0x50, 0x4e, 0x47]), category: 'Photo' }) },
        { name: 'view audit log', allowed: ['SUPER_ADMIN', 'ZONE_ADMIN'], run: (a) => a.auditLogs() },
        { name: 'deactivate user', allowed: ['SUPER_ADMIN'], run: (a) => a.setUserStatus(DEMO_IDS.west[2], 'INACTIVE') },
      ];
      const failures: string[] = [];
      for (const role of ['SUPER_ADMIN', 'ZONE_ADMIN', 'EMPLOYEE'] as Role[]) {
        for (const op of ops) {
          const { as, backend } = fresh();
          const sa = as(DEMO_IDS.sa1);
          const held = eastAssetOf(sa, backend, ANIL);
          const pool = sa.listAssets({ status: 'IN_ZONE', zoneId: DEMO_IDS.zoneEast })[0];
          const newAsset = sa.listAssets({ status: 'NEW' })[0];
          sa.bulkUnassign(DEMO_IDS.west[2], 'free up for admin/deactivation checks');
          const api = as(actorFor[role]);
          const expected = op.allowed.includes(role);
          try {
            op.run(api, { held, pool, newAsset });
            if (!expected) failures.push(`${role} could “${op.name}”`);
          } catch (e) {
            if (expected) failures.push(`${role} was refused “${op.name}”: ${e instanceof Error ? e.message : e}`);
            else if (!isDenied(e)) failures.push(`${role} “${op.name}” failed with a non-permission error: ${e instanceof Error ? e.message : e}`);
          }
        }
      }
      assert(failures.length === 0, failures.join('\n'));
    },
  },
];

const lowBudget = { budgetMin: 4_000_000, budgetMax: 5_000_000 };
let phoneSeq = 0;
const newPhone = () => `98${String(70000000 + ++phoneSeq).padStart(8, '0')}`;

export const leadScenarios: Scenario[] = [
  {
    id: 'lead-access-scope',
    title: 'Leads follow current assignment: others get 404; reassignment revokes access',
    specRef: 'Leads P1, D3',
    run() {
      const { as, backend } = fresh();
      const { lead } = backend.ingestLead({ name: 'Scope Test', phone: newPhone(), source: 'WEBSITE', projectId: 'prj_lakeview', requirement: lowBudget });
      const holder = lead.assigneeId!;
      assert(DEMO_IDS.east.includes(holder as never), 'East project lead should go to an East employee');
      const other = DEMO_IDS.east.find((id) => id !== holder)!;
      expectDenied(() => as(other).getLead(lead.id), 'Another employee opening the lead');
      expectDenied(() => as(DEMO_IDS.zaWest).getLead(lead.id), 'Other zone’s admin opening the lead');
      assert(as(DEMO_IDS.zaEast).getLead(lead.id).id === lead.id, 'Own Zone Admin should see the lead');
      as(DEMO_IDS.zaEast).assignLead(lead.id, other, 'Language preference', lead.version);
      expectDenied(() => as(holder).getLead(lead.id), 'Former holder after reassignment');
      expectDenied(() => as(holder).logContact(lead.id, { channel: 'CALL', outcome: 'CONNECTED' }), 'Former holder logging contact');
      assert(as(other).leadTimeline(lead.id).some((e) => e.type === 'REASSIGNED'), 'Reassignment missing from timeline');
    },
  },
  {
    id: 'lead-dedupe',
    title: 'The same phone from another source is a re-enquiry, not a new lead',
    specRef: 'Leads P1',
    run() {
      const { backend, as } = fresh();
      const phone = newPhone();
      const first = backend.ingestLead({ name: 'Dup Test', phone, source: 'PORTAL_99ACRES', projectId: 'prj_riverside' });
      const count = backend.getState().leads.length;
      const again = backend.ingestLead({ name: 'D. Test', phone: `+91 ${phone.slice(0, 5)}-${phone.slice(5)}`, source: 'FACEBOOK_ADS' });
      assert(again.duplicate && again.lead.id === first.lead.id, 'Repeat enquiry created a new lead');
      assert(backend.getState().leads.length === count, 'Lead count changed');
      const l = as(DEMO_IDS.sa1).getLead(first.lead.id);
      assert(l.reEnquiryCount === 1, 'Re-enquiry count not raised');
      assert(as(DEMO_IDS.sa1).listLeads({ bucket: 're_enquired' }).some((x) => x.id === l.id), 'Not in the re-enquired bucket');
    },
  },
  {
    id: 'lead-round-robin',
    title: 'Round robin shares 30 leads exactly 10 / 10 / 10',
    specRef: 'Leads P2',
    run() {
      const { backend } = fresh();
      const before = Object.fromEntries(DEMO_IDS.east.map((id) => [id, 0]));
      for (let i = 0; i < 30; i++) {
        const { lead } = backend.ingestLead({ name: `RR ${i}`, phone: newPhone(), source: 'WEBSITE', projectId: 'prj_lakeview', requirement: lowBudget });
        before[lead.assigneeId!] += 1;
      }
      assert(Object.values(before).every((n) => n === 10), `Uneven round robin: ${JSON.stringify(before)}`);
    },
  },
  {
    id: 'lead-percent-split',
    title: 'A 60/40 split over 50 leads gives 30 / 20',
    specRef: 'Leads P2',
    run() {
      const { backend, as } = fresh();
      as(DEMO_IDS.sa1).saveRule({
        name: 'Google → West split',
        active: true,
        conditions: { sources: ['GOOGLE_ADS'] },
        action: { type: 'PERCENT', zoneId: DEMO_IDS.zoneWest, split: [{ employeeId: DEMO_IDS.west[0], percent: 60 }, { employeeId: DEMO_IDS.west[1], percent: 40 }] },
      });
      const got: Record<string, number> = {};
      for (let i = 0; i < 50; i++) {
        const { lead } = backend.ingestLead({ name: `PS ${i}`, phone: newPhone(), source: 'GOOGLE_ADS' });
        got[lead.assigneeId ?? 'none'] = (got[lead.assigneeId ?? 'none'] ?? 0) + 1;
      }
      assert(got[DEMO_IDS.west[0]] === 30 && got[DEMO_IDS.west[1]] === 20, `Split off: ${JSON.stringify(got)}`);
    },
  },
  {
    id: 'lead-rules-inactive-and-test',
    title: 'Inactive rules are skipped; “Test rule” changes nothing; rule edits are audited',
    specRef: 'Leads P2',
    run() {
      const { backend, as } = fresh();
      const sa = as(DEMO_IDS.sa1);
      const sample = { source: 'WEBSITE' as const, projectId: 'prj_lakeview', requirement: lowBudget };
      const before = JSON.stringify(backend.getState());
      const preview = sa.testRouting(sample);
      assert(JSON.stringify(backend.getState()) === before, 'Test rule changed data');
      assert(preview.ruleId === 'rule_east_rr', 'Wrong rule previewed');
      sa.setRuleActive('rule_east_rr', false);
      const { lead } = backend.ingestLead({ name: 'Inactive', phone: newPhone(), ...sample });
      assert(lead.assigneeId === null && lead.zoneId === null, 'Inactive rule was applied');
      assert(sa.ruleHistory().some((l) => l.action === 'rule.deactivate' && l.entityId === 'rule_east_rr'), 'Rule change not audited');
    },
  },
  {
    id: 'lead-permissions',
    title: 'Employees can’t manage rules or assign; Zone Admins only route into their own zone',
    specRef: 'Leads P2, 3.2',
    run() {
      const { as, backend } = fresh();
      const anil = as(DEMO_IDS.east[0]);
      const own = anil.listLeads()[0];
      assert(own, 'seed: Anil should have a lead');
      expectDenied(() => anil.listRules(), 'Employee listing rules');
      expectDenied(() => anil.saveRule({ name: 'x', active: true, conditions: {}, action: { type: 'ZONE_POOL', zoneId: DEMO_IDS.zoneEast } }), 'Employee creating a rule');
      expectDenied(() => anil.assignLead(own.id, DEMO_IDS.east[1], 'r', own.version), 'Employee assigning');
      expectDenied(() => anil.simulateIncomingLeads(1), 'Employee simulating leads');
      const kavitha = as(DEMO_IDS.zaEast);
      expectDenied(() => kavitha.saveRule({ name: 'x', active: true, conditions: {}, action: { type: 'ZONE_POOL', zoneId: DEMO_IDS.zoneWest } }), 'Zone Admin routing into another zone');
      expectDenied(() => kavitha.moveRule('rule_east_rr', -1), 'Zone Admin changing priority');
      expectDenied(() => kavitha.setRuleActive('rule_west_split', false), 'Zone Admin toggling another zone’s rule');
      kavitha.saveRule({ name: 'Walk-ins → East pool', active: true, conditions: { sources: ['WALK_IN'] }, action: { type: 'ZONE_POOL', zoneId: DEMO_IDS.zoneEast } });
      const { lead } = anil.createLead({ name: 'Walk In', phone: newPhone(), source: 'WALK_IN' });
      assert(lead.assigneeId === DEMO_IDS.east[0], 'Employee capture should assign to themselves');
      assert(backend.checkConstraints().length === 0, 'Constraints violated');
    },
  },
  {
    id: 'lead-pipeline-and-sla',
    title: 'Pipeline follows its transition table; first contact and response-time limits work',
    specRef: 'Leads P1, P3',
    run() {
      const { as, backend, clock } = fresh();
      const { lead } = backend.ingestLead({ name: 'Pipeline', phone: newPhone(), source: 'REFERRAL', projectId: 'prj_riverside' });
      const api = as(lead.assigneeId!);
      expectError(() => api.changeLeadStatus(lead.id, 'NEGOTIATION', '', lead.version), 'INVALID_TRANSITION', 'Skipping stages');
      expectError(() => api.changeLeadStatus(lead.id, 'LOST', '', lead.version), 'VALIDATION_FAILED', 'Lost without a reason');
      assert(api.getLead(lead.id).sla === 'pending', 'New lead should be pending');
      clock.advance(61 * 60000);
      assert(api.getLead(lead.id).sla === 'escalated', 'Uncontacted lead should escalate after 60 min');
      assert(as(DEMO_IDS.zaWest).listLeads({ bucket: 'escalated' }).some((l) => l.id === lead.id), 'Zone Admin doesn’t see the escalation');
      const after = api.logContact(lead.id, { channel: 'CALL', outcome: 'CONNECTED', nextFollowUpAt: new Date(clock.t + 86400000).toISOString() });
      assert(after.status === 'CONTACTED' && after.sla === 'met' && after.firstContactedAt, 'First contact not recorded');
      assert(api.leadFollowUps().some((f) => f.lead.id === lead.id), 'Follow-up not listed');
      assert(api.leadScore(lead.id).lines.some((l) => l.label === 'Spoke with us'), 'Score ignores the conversation');
    },
  },
];

export const fieldScenarios: Scenario[] = [
  {
    id: 'visit-geo-check-in',
    title: 'Site visit check-in is verified within the radius and flagged outside it; only the visiting employee can check in',
    specRef: 'Leads P4',
    run() {
      const { as, backend } = fresh();
      const make = () => {
        const { lead } = backend.ingestLead({ name: 'Visit Test', phone: newPhone(), source: 'WEBSITE', projectId: 'prj_lakeview', requirement: lowBudget });
        const api = as(lead.assigneeId!);
        api.logContact(lead.id, { channel: 'CALL', outcome: 'CONNECTED' });
        const v = api.scheduleVisit(lead.id, { projectId: 'prj_lakeview', scheduledAt: new Date(Date.now() + 3600000).toISOString() });
        return { lead: api.getLead(lead.id), api, v };
      };
      const p = backend.getState().projects.find((x) => x.id === 'prj_lakeview')!;
      const a = make();
      assert(a.lead.status === 'VISIT_SCHEDULED', 'Scheduling should move the lead to Visit scheduled');
      const other = DEMO_IDS.east.find((id) => id !== a.lead.assigneeId)!;
      expectDenied(() => as(other).checkInVisit(a.v.id, { lat: p.lat, lng: p.lng, accuracy: 10 }), 'Another employee checking in');
      expectDenied(() => as(DEMO_IDS.zaEast).checkInVisit(a.v.id, { lat: p.lat, lng: p.lng, accuracy: 10 }), 'Zone Admin checking in for someone');
      const near = a.api.checkInVisit(a.v.id, { lat: p.lat + 0.0005, lng: p.lng, accuracy: 10 });
      assert(near.checkIn?.verified && near.checkIn.distanceM < 200, `Should verify at ${near.checkIn?.distanceM} m`);
      const b = make();
      const far = b.api.checkInVisit(b.v.id, { lat: p.lat + 0.02, lng: p.lng, accuracy: 10 });
      assert(far.checkIn && !far.checkIn.verified && far.checkIn.distanceM > 2000, 'Should flag a check-in 2 km away');
      const done = b.api.completeVisit(b.v.id, 'INTERESTED', '');
      assert(done.status === 'COMPLETED' && b.api.getLead(b.lead.id).status === 'VISIT_DONE', 'Completing should move the lead to Visit done');
    },
  },
  {
    id: 'clock-in-required',
    title: 'With “clock in first” on, employees can’t work leads until they clock in',
    specRef: 'Leads P4',
    run() {
      const { as } = fresh();
      as(DEMO_IDS.sa1).setFieldSettings({ requireClockIn: true });
      const lakshmi = as(DEMO_IDS.west[2]);
      const lead = lakshmi.listLeads().find((l) => l.status !== 'LOST' && l.status !== 'CONVERTED');
      assert(lead, 'seed: Lakshmi should have an open lead');
      assert(!lakshmi.isClockedIn(), 'seed: Lakshmi should not be clocked in today');
      expectError(() => lakshmi.logContact(lead.id, { channel: 'CALL', outcome: 'NO_ANSWER' }), 'CLOCK_IN_REQUIRED', 'Logging contact before clock-in');
      lakshmi.clockIn(null);
      lakshmi.logContact(lead.id, { channel: 'CALL', outcome: 'NO_ANSWER' });
      lakshmi.clockOut();
      expectError(() => lakshmi.addLeadNote(lead.id, 'x'), 'CLOCK_IN_REQUIRED', 'Working after clock-out');
      expectDenied(() => lakshmi.setFieldSettings({ requireClockIn: false }), 'Employee changing the setting');
    },
  },
  {
    id: 'lead-conversion',
    title: 'Converting a lead creates an assigned asset in one step; the lead becomes read-only',
    specRef: 'Leads P5',
    run() {
      const { as, backend } = fresh();
      const { lead } = backend.ingestLead({ name: 'Convert Me', phone: newPhone(), source: 'REFERRAL', projectId: 'prj_riverside' });
      const emp = as(lead.assigneeId!);
      emp.logContact(lead.id, { channel: 'CALL', outcome: 'CONNECTED' });
      const q = emp.changeLeadStatus(lead.id, 'QUALIFIED', '', emp.getLead(lead.id).version);
      const input = { assetTypeId: 'at_property', assetName: 'Riverside 1204', address: 'Tower B 1204', city: 'Bengaluru', state: 'Karnataka', postalCode: '560022' };
      expectDenied(() => emp.convertLead(lead.id, input, q.version), 'Employee converting');
      expectDenied(() => as(DEMO_IDS.zaEast).convertLead(lead.id, input, q.version), 'Other zone’s admin converting');
      const rohit = as(DEMO_IDS.zaWest);
      for (const failAt of ['after_asset', 'after_zone', 'after_employee'] as const) {
        const before = JSON.stringify(backend.getState());
        try {
          rohit.convertLead(lead.id, input, q.version, { failAt });
        } catch {
          /* expected */
        }
        assert(JSON.stringify(backend.getState()) === before, `Data changed after failure at ${failAt}`);
      }
      const { asset } = rohit.convertLead(lead.id, input, q.version);
      assert(asset.currentEmployeeId === lead.assigneeId && asset.currentZoneId === DEMO_IDS.zoneWest && asset.status === 'ASSIGNED', 'Asset not assigned like the lead');
      assert(emp.getAsset(asset.id).sourceLeadId === lead.id, 'Employee can’t see the new asset, or it isn’t linked');
      const after = emp.getLead(lead.id);
      assert(after.status === 'CONVERTED' && after.convertedAssetId === asset.id, 'Lead not marked converted');
      expectError(() => emp.logContact(lead.id, { channel: 'CALL', outcome: 'CONNECTED' }), 'LEAD_CLOSED', 'Logging on a converted lead');
      expectError(() => rohit.convertLead(lead.id, input, after.version), 'LEAD_NOT_READY', 'Converting twice');
      assert(backend.checkConstraints().length === 0, 'Constraints violated');
    },
  },
  {
    id: 'lead-reports',
    title: 'Reports are scoped by role, the funnel never grows, and cost per lead uses the entered spend',
    specRef: 'Leads P5',
    run() {
      const { as } = fresh();
      const sa = as(DEMO_IDS.sa1).leadReport(null);
      const anil = as(DEMO_IDS.east[0]).leadReport(null);
      const kavitha = as(DEMO_IDS.zaEast).leadReport(null);
      assert(anil.totals.leads === as(DEMO_IDS.east[0]).listLeads().length, 'Employee report not limited to own leads');
      assert(kavitha.totals.leads <= sa.totals.leads && anil.totals.leads <= kavitha.totals.leads, 'Scopes out of order');
      assert(anil.leaderboard.length === 0 && anil.bySource.every((r) => r.spend === 0), 'Employee sees team or spend data');
      assert(sa.funnel.every((f, i) => i === 0 || f.count <= sa.funnel[i - 1].count), 'Funnel grows somewhere');
      assert(sa.totals.converted > 0 && sa.funnel[sa.funnel.length - 1].count === sa.totals.converted, 'Converted count mismatch');
      const g = sa.bySource.find((r) => r.source === 'GOOGLE_ADS');
      assert(g && g.spend > 0 && (g.leads === 0 || g.costPerLead === Math.round(g.spend / g.leads)), 'Cost per lead wrong');
    },
  },
];

scenarios.push(...leadScenarios);
fieldScenarios.push({
  id: 'lead-export',
  title: 'Lead export: employees get only their own leads, date range is inclusive, every export is audited and the file is a valid .xlsx',
  specRef: 'Leads export',
  run() {
    const { as, backend } = fresh();
    const anil = as(ANIL);
    const own = anil.listLeads();
    const all = anil.exportLeads({});
    assert(all.count === own.length && all.count > 0, `Employee export should have all ${own.length} of their leads, got ${all.count}`);
    assert(all.rows.every((r) => r[14] === anil.me().fullName), 'Employee export should only contain their own leads');
    expectDenied(() => anil.exportLeads({ assigneeId: DEEPA }), 'Employee exporting another employee’s leads');
    const owners = anil.leadExportOwners();
    assert(owners.length === 1 && owners[0].id === ANIL, 'Employee should only be offered themselves');

    // Inclusive IST day range around one lead's enquiry date.
    const pick = own[0];
    const day = new Date(Date.parse(pick.createdAt) + 330 * 60000).toISOString().slice(0, 10);
    const oneDay = anil.exportLeads({ from: day, to: day });
    assert(oneDay.rows.some((r) => r[0] === pick.leadCode), 'A one-day range should include leads from that day');
    expectError(() => anil.exportLeads({ from: '2026-05-10', to: '2026-05-01' }), 'INVALID_RANGE', 'From after To');

    const before = backend.getState().auditLogs.length;
    anil.exportLeads({ from: day, to: day }, { dryRun: true });
    assert(backend.getState().auditLogs.length === before, 'The live preview should not write to the audit log');
    anil.exportLeads({});
    const log = backend.getState().auditLogs.at(-1)!;
    assert(log.action === 'lead.export' && log.userId === ANIL && log.newValues?.count === all.count, 'A real export should be audited with the count');

    const za = as(DEMO_IDS.zaEast).exportLeads({});
    const sa = as(DEMO_IDS.sa1).exportLeads({});
    assert(za.rows.every((r) => r[13] === 'East Zone') && za.count < sa.count, 'Zone Admin export should stay inside the zone');
    const deepa = as(DEMO_IDS.zaEast).exportLeads({ assigneeId: DEEPA });
    assert(deepa.count === as(DEEPA).listLeads().length, 'Zone Admin can export one employee’s leads');

    const bytes = buildXlsx([{ name: 'Leads', columns: all.columns, rows: all.rows }]);
    assert(bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 3 && bytes[3] === 4, 'The file should be a zip (.xlsx)');
  },
});

scenarios.push(...fieldScenarios);

export interface ScenarioResult {
  scenario: Scenario;
  ok: boolean;
  error?: string;
  ms: number;
}

export function runScenarios(): ScenarioResult[] {
  return scenarios.map((s) => {
    const t = performance.now();
    try {
      s.run();
      return { scenario: s, ok: true, ms: performance.now() - t };
    } catch (e) {
      return { scenario: s, ok: false, error: e instanceof Error ? e.message : String(e), ms: performance.now() - t };
    }
  });
}
