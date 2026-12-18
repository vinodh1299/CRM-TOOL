/**
 * Dummy data (spec 17: 2 zones, a Zone Admin per zone, 3 employees per zone,
 * 20 sample assets). Plus a second Super Admin, as 5 requires two.
 *
 * Assets and their history are created by replaying real operations through the
 * mock backend with a simulated clock, so every record obeys the same rules and
 * constraints as data created in the UI, and the audit log is genuine.
 */
import { createBackend } from './backend';
import { randomLeadInput, repeatEnquiry } from './leads';
import type { ActivityType, AssetStatus, AssignmentRule, DbState, Project, User } from './types';

const DAY = 86400000;
const HOUR = 3600000;

function user(
  id: string,
  code: string,
  fullName: string,
  email: string,
  role: User['role'],
  zoneId: string | null,
  designation: string,
  createdAt: string,
): User {
  return {
    id,
    employeeCode: code,
    fullName,
    email,
    phone: '+91 98450 ' + code.slice(-5).padStart(5, '0'),
    role,
    zoneId,
    designation,
    department: role === 'SUPER_ADMIN' ? 'Head Office' : 'Field Operations',
    status: 'ACTIVE',
    permissionFlags: {},
    lastLoginAt: null,
    createdAt,
  };
}

export const DEMO_IDS = {
  sa1: 'u_sa1',
  sa2: 'u_sa2',
  zaEast: 'u_za_e',
  zaWest: 'u_za_w',
  east: ['u_e1', 'u_e2', 'u_e3'],
  west: ['u_w1', 'u_w2', 'u_w3'],
  zoneEast: 'z_east',
  zoneWest: 'z_west',
} as const;

interface AssetPlan {
  name: string;
  type: number;
  owner: string;
  address: string;
  pin: string;
  zone?: 'E' | 'W';
  /** employee index in zone, or holders in order (reassignments) */
  holders?: number[];
  status?: AssetStatus;
  transferTo?: { zone: 'E' | 'W'; holder?: number };
}

const EAST_AREAS = ['Whitefield', 'Indiranagar', 'KR Puram', 'Marathahalli', 'HAL 2nd Stage', 'Mahadevapura'];
const WEST_AREAS = ['Rajajinagar', 'Vijayanagar', 'Malleshwaram', 'Basaveshwaranagar', 'Nagarbhavi', 'Yeshwanthpur'];

const PLANS: AssetPlan[] = [
  { name: 'Residential plot — survey no. 41/2', type: 0, owner: 'Ramesh Gowda', address: '41/2, 3rd Cross, Whitefield', pin: '560066' },
  { name: 'Delivery van KA-03-MN-4471', type: 1, owner: 'Shalini Traders', address: '12, 1st Main, Rajajinagar', pin: '560010' },
  { name: 'Water damage claim — flat 2B', type: 2, owner: 'Nikhil Menon', address: 'Flat 2B, Prestige Lakeside, Varthur', pin: '560087' },
  { name: 'Commercial unit — ground floor', type: 0, owner: 'Banu Enterprises', address: '88, CMH Road, Indiranagar', pin: '560038', zone: 'E' },
  { name: 'Generator set 62.5 kVA', type: 3, owner: 'Hotel Sagar Comforts', address: '5, Dr Rajkumar Road, Rajajinagar', pin: '560010', zone: 'W' },
  { name: 'Independent house — 30x40 site', type: 0, owner: 'Venkatesh Prasad', address: '214, 5th Cross, KR Puram', pin: '560036', zone: 'E', holders: [0, 1], status: 'IN_PROGRESS' },
  { name: 'Two-wheeler KA-53-HK-2210', type: 1, owner: 'Ayesha Siddiqui', address: '19, Outer Ring Road, Marathahalli', pin: '560037', zone: 'E', holders: [0, 1], status: 'ON_HOLD' },
  { name: 'Fire damage claim — warehouse', type: 2, owner: 'Kiran Logistics', address: 'Plot 7, EPIP Zone, Whitefield', pin: '560066', zone: 'E', holders: [0], status: 'IN_PROGRESS' },
  { name: 'Office lease — 2nd floor', type: 0, owner: 'Sunita Reddy', address: '402, 80 Feet Road, HAL 2nd Stage', pin: '560008', zone: 'E', holders: [0], status: 'ASSIGNED' },
  { name: 'Forklift Model FD25', type: 3, owner: 'Mahadevapura Steel Works', address: '23, Industrial Area, Mahadevapura', pin: '560048', zone: 'E', holders: [1], status: 'RESOLVED' },
  { name: 'Agricultural land — 2 acres', type: 0, owner: 'Manjunath K', address: 'Sy. No. 112, Hoskote Road, KR Puram', pin: '560036', zone: 'E', holders: [2], status: 'IN_PROGRESS' },
  { name: 'Car KA-02-AB-9920', type: 1, owner: 'Pooja Hegde', address: '7, 9th Main, Vijayanagar', pin: '560040', zone: 'W', holders: [0], status: 'IN_PROGRESS' },
  { name: 'Theft claim — retail store', type: 2, owner: 'Malleshwaram Silks', address: '31, Sampige Road, Malleshwaram', pin: '560003', zone: 'W', holders: [0], status: 'ASSIGNED' },
  { name: 'Apartment 504 — Tower C', type: 0, owner: 'Harish Kulkarni', address: '504, Brigade Gateway, Yeshwanthpur', pin: '560055', zone: 'W', holders: [1], status: 'IN_PROGRESS' },
  { name: 'CNC machine VMC-850', type: 3, owner: 'Precision Tools Pvt Ltd', address: '9, Peenya Industrial Area', pin: '560058', zone: 'W', holders: [1, 0], status: 'IN_PROGRESS' },
  { name: 'Shop premises — corner unit', type: 0, owner: 'Abdul Rahman', address: '66, Magadi Road, Basaveshwaranagar', pin: '560079', zone: 'W', holders: [2], status: 'ASSIGNED' },
  { name: 'Tractor KA-41-T-0083', type: 1, owner: 'Shivakumar Farms', address: 'Nagarbhavi Main Road', pin: '560072', zone: 'W', holders: [2], status: 'IN_PROGRESS' },
  { name: 'Flood damage claim — basement', type: 2, owner: 'Green Meadows RWA', address: '1, Green Meadows, Mahadevapura', pin: '560048', zone: 'E', holders: [2], status: 'IN_PROGRESS', transferTo: { zone: 'W', holder: 1 } },
  { name: 'Printing press — Heidelberg', type: 3, owner: 'Sri Lakshmi Printers', address: '14, Old Madras Road, Indiranagar', pin: '560038', zone: 'E', holders: [1], status: 'CLOSED' },
  { name: 'Villa 12 — Palm Grove', type: 0, owner: 'Deepak Chawla', address: 'Villa 12, Palm Grove, Rajajinagar', pin: '560010', zone: 'W', holders: [0], status: 'ON_HOLD' },
];

const STATUS_PATH: Record<string, AssetStatus[]> = {
  ASSIGNED: [],
  IN_PROGRESS: ['IN_PROGRESS'],
  ON_HOLD: ['IN_PROGRESS', 'ON_HOLD'],
  RESOLVED: ['IN_PROGRESS', 'RESOLVED'],
  CLOSED: ['IN_PROGRESS', 'RESOLVED', 'CLOSED'],
};

const ACTIVITY_SCRIPTS: { type: ActivityType; subject: string; description: string }[] = [
  { type: 'CALL', subject: 'Introductory call with owner', description: 'Explained the process and confirmed contact details. Owner prefers calls after 4 pm.' },
  { type: 'VISIT', subject: 'Site visit and photographs', description: 'Visited the location, took photographs of the current condition and verified the address.' },
  { type: 'MEETING', subject: 'Document review meeting', description: 'Reviewed submitted papers with the owner. Two documents are still pending.' },
  { type: 'EMAIL', subject: 'Sent checklist of pending documents', description: 'Emailed the list of pending documents with the submission deadline.' },
  { type: 'NOTE', subject: 'Internal note on valuation', description: 'Valuation estimate requested from the panel valuer; expected within a week.' },
  { type: 'CALL', subject: 'Reminder call about pending papers', description: 'Owner confirmed papers will be ready by next week.' },
];

export function createSeed(now: Date = new Date()): DbState {
  const start = now.getTime() - 60 * DAY;
  const t0 = new Date(start).toISOString();
  const base: DbState = {
    users: [
      user(DEMO_IDS.sa1, 'EMP-1001', 'Priya Raman', 'priya.raman@demo.local', 'SUPER_ADMIN', null, 'Operations Head', t0),
      user(DEMO_IDS.sa2, 'EMP-1002', 'Arjun Mehta', 'arjun.mehta@demo.local', 'SUPER_ADMIN', null, 'IT Administrator', t0),
      user(DEMO_IDS.zaEast, 'EMP-1101', 'Kavitha Nair', 'kavitha.nair@demo.local', 'ZONE_ADMIN', DEMO_IDS.zoneEast, 'Zone Manager', t0),
      user(DEMO_IDS.zaWest, 'EMP-1201', 'Rohit Sharma', 'rohit.sharma@demo.local', 'ZONE_ADMIN', DEMO_IDS.zoneWest, 'Zone Manager', t0),
      user('u_e1', 'EMP-1102', 'Anil Kumar', 'anil.kumar@demo.local', 'EMPLOYEE', DEMO_IDS.zoneEast, 'Field Officer', t0),
      user('u_e2', 'EMP-1103', 'Deepa Iyer', 'deepa.iyer@demo.local', 'EMPLOYEE', DEMO_IDS.zoneEast, 'Field Officer', t0),
      user('u_e3', 'EMP-1104', 'Suresh Babu', 'suresh.babu@demo.local', 'EMPLOYEE', DEMO_IDS.zoneEast, 'Senior Field Officer', t0),
      user('u_w1', 'EMP-1202', 'Meera Joshi', 'meera.joshi@demo.local', 'EMPLOYEE', DEMO_IDS.zoneWest, 'Field Officer', t0),
      user('u_w2', 'EMP-1203', 'Farhan Ali', 'farhan.ali@demo.local', 'EMPLOYEE', DEMO_IDS.zoneWest, 'Field Officer', t0),
      user('u_w3', 'EMP-1204', 'Lakshmi Rao', 'lakshmi.rao@demo.local', 'EMPLOYEE', DEMO_IDS.zoneWest, 'Senior Field Officer', t0),
    ],
    zones: [
      { id: DEMO_IDS.zoneEast, name: 'East Zone', code: 'EZ', description: 'Whitefield, KR Puram, Indiranagar, Marathahalli', status: 'ACTIVE', createdAt: t0 },
      { id: DEMO_IDS.zoneWest, name: 'West Zone', code: 'WZ', description: 'Rajajinagar, Vijayanagar, Malleshwaram, Yeshwanthpur', status: 'ACTIVE', createdAt: t0 },
    ],
    assetTypes: [
      { id: 'at_property', name: 'Property', active: true },
      { id: 'at_vehicle', name: 'Vehicle', active: true },
      { id: 'at_claim', name: 'Insurance claim', active: true },
      { id: 'at_equipment', name: 'Equipment', active: true },
    ],
    assets: [],
    zoneAssignments: [],
    employeeAssignments: [],
    activities: [],
    documents: [],
    auditLogs: [],
    projects: PROJECTS,
    leads: [],
    leadEvents: [],
    assignmentRules: seedRules(t0),
    ruleCounters: {},
    siteVisits: [],
    attendance: [],
    campaignSpend: [],
    fieldSettings: { requireClockIn: false, geofenceRadiusM: 200 },
    seq: { asset: 0, audit: 0, id: 0, request: 0, lead: 0 },
  };
  // Zone Admin in East may register assets — shows the permission flag in action.
  base.users[2].permissionFlags = { 'asset.register': true };

  let clock = start;
  const backend = createBackend(base, { now: () => new Date(clock) });
  const sa = backend.forUser(DEMO_IDS.sa1);
  const zoneId = (z: 'E' | 'W') => (z === 'E' ? DEMO_IDS.zoneEast : DEMO_IDS.zoneWest);
  const empId = (z: 'E' | 'W', i: number) => (z === 'E' ? DEMO_IDS.east[i] : DEMO_IDS.west[i]);
  const zaFor = (z: 'E' | 'W') => backend.forUser(z === 'E' ? DEMO_IDS.zaEast : DEMO_IDS.zaWest);
  const types = base.assetTypes.map((t) => t.id);
  let script = 0;

  const logActivities = (assetId: string, authorId: string, count: number) => {
    const api = backend.forUser(authorId);
    for (let k = 0; k < count; k++) {
      clock += 2 * DAY + (k % 3) * HOUR;
      const s = ACTIVITY_SCRIPTS[script++ % ACTIVITY_SCRIPTS.length];
      api.addActivity(assetId, {
        activityType: s.type,
        subject: s.subject,
        description: s.description,
        activityAt: new Date(clock - 2 * HOUR).toISOString(),
        status: 'COMPLETED',
      });
    }
  };

  PLANS.forEach((p, i) => {
    clock = start + i * 2 * DAY + 9 * HOUR;
    const area = p.zone === 'W' ? WEST_AREAS : EAST_AREAS;
    const { asset } = sa.registerAsset({
      assetTypeId: types[p.type],
      assetName: p.name,
      description: `Case received from head office for follow-up. ${area[i % area.length]} locality.`,
      ownerName: p.owner,
      ownerContact: `+91 9${String(800000000 + i * 7919).slice(0, 9)}`,
      ownerEmail: p.owner.toLowerCase().replace(/[^a-z]+/g, '.') + '@example.com',
      address: p.address,
      city: 'Bengaluru',
      state: 'Karnataka',
      postalCode: p.pin,
    });
    if (!p.zone) return;
    let a = sa.assignZone(asset.id, zoneId(p.zone), 'Initial allocation', asset.version);
    if (!p.holders?.length) return;

    clock += 1 * DAY;
    const za = zaFor(p.zone);
    a = za.assignEmployee(a.id, empId(p.zone, p.holders[0]), 'Allocated as per workload', a.version);
    const first = empId(p.zone, p.holders[0]);
    const holderApi = backend.forUser(first);
    for (const st of STATUS_PATH[p.status ?? 'ASSIGNED'].slice(0, 1)) {
      clock += HOUR;
      a = holderApi.changeStatus(a.id, st, '', a.version);
    }
    logActivities(a.id, first, 2);

    for (const next of p.holders.slice(1)) {
      clock += DAY;
      a = za.reassign(a.id, empId(p.zone, next), 'Workload rebalancing', backend.forUser(DEMO_IDS.sa1).getAsset(a.id).version);
      logActivities(a.id, empId(p.zone, next), 1);
    }

    if (p.transferTo) {
      clock += DAY;
      const cur = sa.getAsset(a.id);
      a = sa.transfer(a.id, zoneId(p.transferTo.zone), p.transferTo.holder !== undefined ? empId(p.transferTo.zone, p.transferTo.holder) : null, 'Location falls under West Zone jurisdiction', cur.version);
      if (p.transferTo.holder !== undefined) {
        const h = empId(p.transferTo.zone, p.transferTo.holder);
        clock += HOUR;
        a = backend.forUser(h).changeStatus(a.id, 'IN_PROGRESS', '', a.version);
        logActivities(a.id, h, 1);
      }
    }

    const holderNow = sa.getAsset(a.id).currentEmployeeId;
    // a document on some assets
    if (i % 3 === 0 && holderNow) {
      clock += HOUR;
      backend.forUser(holderNow).uploadDocument(a.id, {
        fileName: i % 2 ? 'site-inspection-report.pdf' : 'owner-id-proof.pdf',
        mimeType: 'application/pdf',
        size: 182_000 + i * 1000,
        head: new Uint8Array([0x25, 0x50, 0x44, 0x46]),
        category: i % 2 ? 'Inspection report' : 'Identity proof',
      });
    }
    const path = STATUS_PATH[p.status ?? 'ASSIGNED'].slice(1);
    for (const st of path) {
      clock += DAY;
      const actorId = st === 'CLOSED' ? DEMO_IDS.zaEast : holderNow!;
      const reason = st === 'ON_HOLD' ? 'Waiting for owner to submit title documents' : st === 'CLOSED' ? 'All work completed and verified' : '';
      a = backend.forUser(actorId).changeStatus(a.id, st, reason, sa.getAsset(a.id).version);
    }

  });

  // Follow-ups relative to "now": some overdue, some today, some upcoming.
  clock = now.getTime() - 3 * HOUR;
  const followUps: [string, number, string][] = [
    ['u_e2', -2 * DAY, 'Collect pending title deed copy'],
    ['u_e1', 2 * HOUR, 'Call owner to confirm site visit'],
    ['u_e3', 1 * DAY + 3 * HOUR, 'Meet valuer at the site'],
    ['u_w1', -1 * DAY, 'Chase police FIR copy'],
    ['u_w2', 4 * HOUR, 'Visit Peenya unit for machine inspection'],
    ['u_w3', 3 * DAY, 'Submit vehicle valuation to head office'],
    ['u_e1', 5 * DAY, 'Review lease draft with owner'],
  ];
  for (const [uid, offset, subject] of followUps) {
    const api = backend.forUser(uid);
    const mine = api.listAssets().filter((x) => x.status !== 'CLOSED');
    if (!mine.length) continue;
    const target = mine[followUps.indexOf(followUps.find((f) => f[2] === subject)!) % mine.length];
    api.addActivity(target.id, {
      activityType: 'FOLLOW_UP',
      subject,
      description: '',
      activityAt: new Date(now.getTime() + offset).toISOString(),
      status: 'PLANNED',
    });
  }

  seedLeads(backend, now, (t) => (clock = t));

  const violations = backend.checkConstraints();
  if (violations.length) throw new Error('Seed violates constraints: ' + violations.join('; '));
  return backend.getState();
}

// ------------------------------- leads -------------------------------

/** Fictional projects (names are invented). */
const PROJECTS: Project[] = [
  { id: 'prj_lakeview', name: 'Lakeview Residences', location: 'Whitefield', lat: 12.9698, lng: 77.75, zoneId: DEMO_IDS.zoneEast, propertyType: 'APARTMENT', priceFrom: 9_500_000, active: true },
  { id: 'prj_palmgrove', name: 'Palm Grove Villas', location: 'Sarjapur Road', lat: 12.91, lng: 77.685, zoneId: DEMO_IDS.zoneEast, propertyType: 'VILLA', priceFrom: 28_000_000, active: true },
  { id: 'prj_techcorridor', name: 'Tech Corridor Offices', location: 'KR Puram', lat: 13.0076, lng: 77.695, zoneId: DEMO_IDS.zoneEast, propertyType: 'COMMERCIAL', priceFrom: 15_000_000, active: true },
  { id: 'prj_riverside', name: 'Riverside Towers', location: 'Yeshwanthpur', lat: 13.0285, lng: 77.54, zoneId: DEMO_IDS.zoneWest, propertyType: 'APARTMENT', priceFrom: 11_000_000, active: true },
  { id: 'prj_heritage', name: 'Heritage Homes', location: 'Malleshwaram', lat: 13.0035, lng: 77.571, zoneId: DEMO_IDS.zoneWest, propertyType: 'APARTMENT', priceFrom: 18_000_000, active: true },
  { id: 'prj_greenacres', name: 'Green Acres Plots', location: 'Nagarbhavi', lat: 12.96, lng: 77.51, zoneId: DEMO_IDS.zoneWest, propertyType: 'PLOT', priceFrom: 6_000_000, active: true },
];
const EAST_PROJECTS = PROJECTS.filter((p) => p.zoneId === DEMO_IDS.zoneEast).map((p) => p.id);
const WEST_PROJECTS = PROJECTS.filter((p) => p.zoneId === DEMO_IDS.zoneWest).map((p) => p.id);

function seedRules(t0: string): AssignmentRule[] {
  const base = { createdBy: DEMO_IDS.sa1, createdAt: t0, updatedAt: t0 };
  return [
    { ...base, id: 'rule_premium', name: 'Premium East budgets (₹2 Cr+) → Suresh', order: 1, active: true, conditions: { projectIds: EAST_PROJECTS, budgetMin: 20_000_000 }, action: { type: 'USER', zoneId: DEMO_IDS.zoneEast, employeeId: DEMO_IDS.east[2] } },
    { ...base, id: 'rule_east_rr', name: 'East projects — round robin', order: 2, active: true, conditions: { projectIds: EAST_PROJECTS }, action: { type: 'ROUND_ROBIN', zoneId: DEMO_IDS.zoneEast, employeeIds: [] } },
    { ...base, id: 'rule_west_split', name: 'West projects — 60/40 split', order: 3, active: true, conditions: { projectIds: WEST_PROJECTS }, action: { type: 'PERCENT', zoneId: DEMO_IDS.zoneWest, split: [{ employeeId: DEMO_IDS.west[0], percent: 60 }, { employeeId: DEMO_IDS.west[1], percent: 40 }] } },
    { ...base, id: 'rule_fb_pool', name: 'Facebook ads → East pool', order: 4, active: false, conditions: { sources: ['FACEBOOK_ADS'] }, action: { type: 'ZONE_POOL', zoneId: DEMO_IDS.zoneEast } },
  ];
}

/** Small deterministic PRNG so the demo data is the same on every reset. */
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type SeedBackend = ReturnType<typeof createBackend>;

function seedLeads(backend: SeedBackend, now: Date, setClock: (t: number) => void) {
  const rng = mulberry32(2026);
  const MIN = 60000;
  const N = now.getTime();
  let t = N - 20 * DAY;
  const at = (ms: number) => setClock(ms);

  for (let i = 0; i < 34; i++) {
    t += 13 * HOUR + Math.floor(rng() * 3 * HOUR);
    at(t);
    const { lead } = backend.ingestLead(randomLeadInput(PROJECTS, rng));
    let assignee = lead.assigneeId;
    // Unrouted leads: the Super Admin hands some of them out
    if (!assignee && i % 2 === 0) {
      at(t + 20 * MIN);
      const target = i % 4 === 0 ? DEMO_IDS.east[0] : DEMO_IDS.west[2];
      backend.forUser(DEMO_IDS.sa1).assignLead(lead.id, target, '', lead.version);
      assignee = target;
    }
    if (!assignee) continue;
    const api = backend.forUser(assignee);
    const v = () => api.getLead(lead.id).version;
    const step = (mins: number) => at(t + mins * MIN);
    const pattern = i % 6;
    step(5 + Math.floor(rng() * 40));
    if (pattern === 5) continue; // never contacted
    if (pattern === 1) {
      api.logContact(lead.id, { channel: 'CALL', outcome: 'NO_ANSWER', note: 'Phone switched off' });
      api.setLeadFollowUp(lead.id, new Date(N + (i % 3 === 0 ? -1 * DAY : 4 * HOUR)).toISOString(), 'Try calling again');
      continue;
    }
    if (pattern === 4) {
      api.logContact(lead.id, { channel: 'WHATSAPP', outcome: 'SENT', template: 'Introduction', note: 'Sent intro message' });
      api.setLeadFollowUp(lead.id, new Date(N + 2 * DAY).toISOString(), 'Check if they read the brochure');
      continue;
    }
    api.logContact(lead.id, { channel: 'CALL', outcome: pattern === 3 ? 'NOT_INTERESTED' : 'CONNECTED', note: pattern === 3 ? 'Looking in another area' : 'Discussed requirement and budget' });
    if (pattern === 3) {
      step(90);
      api.changeLeadStatus(lead.id, 'LOST', 'Location not suitable', v());
      continue;
    }
    step(120);
    api.changeLeadStatus(lead.id, 'QUALIFIED', '', v());
    step(24 * 60);
    const current = api.getLead(lead.id);
    const project = PROJECTS.find((p) => p.id === current.projectId && p.zoneId === current.zoneId) ?? PROJECTS.find((p) => p.zoneId === current.zoneId)!;
    if (pattern === 0) {
      api.scheduleVisit(lead.id, { projectId: project.id, scheduledAt: new Date(N + (i % 4 === 0 ? 3 * HOUR : 1 * DAY)).toISOString(), notes: 'Confirm on WhatsApp the day before' });
      continue;
    }
    // pattern 2: visit done (some verified on site, some checked in away from it), then negotiation
    const visitAt = t + 24 * 60 * MIN + 3 * DAY;
    const visit = api.scheduleVisit(lead.id, { projectId: project.id, scheduledAt: new Date(visitAt).toISOString() });
    at(visitAt + 10 * MIN);
    const onSite = i % 3 !== 1;
    const offset = onSite ? 0.0004 : 0.011; // ~45 m vs ~1.2 km
    api.checkInVisit(visit.id, { lat: project.lat + offset, lng: project.lng, accuracy: onSite ? 18 : 35 }, true);
    at(visitAt + 70 * MIN);
    api.completeVisit(visit.id, 'INTERESTED', 'Liked the east-facing units. Wants a better price on parking.');
    at(visitAt + 4 * DAY);
    api.changeLeadStatus(lead.id, 'NEGOTIATION', '', v());
    if (i % 4 === 2) {
      at(visitAt + 6 * DAY);
      const admin = backend.forUser(current.zoneId === DEMO_IDS.zoneEast ? DEMO_IDS.zaEast : DEMO_IDS.zaWest);
      admin.convertLead(lead.id, { assetTypeId: 'at_property', assetName: `${project.name} — ${current.name}`, address: `Unit allotment pending, ${project.name}, ${project.location}`, city: 'Bengaluru', state: 'Karnataka', postalCode: project.zoneId === DEMO_IDS.zoneEast ? '560066' : '560022', note: 'Booking amount received.' }, admin.getLead(lead.id).version);
    }
  }

  // A cancelled visit and a no-show, for the visit report
  const qualified = backend.getState().leads.filter((l) => l.status === 'VISIT_SCHEDULED' && l.assigneeId).slice(0, 2);
  qualified.forEach((l, k) => {
    const api = backend.forUser(l.assigneeId!);
    const p = PROJECTS.find((x) => x.zoneId === l.zoneId)!;
    at(N - (3 - k) * DAY);
    const extra = api.scheduleVisit(l.id, { projectId: p.id, scheduledAt: new Date(N - (3 - k) * DAY + 2 * HOUR).toISOString() });
    at(N - (3 - k) * DAY + 3 * HOUR);
    api.cancelVisit(extra.id, k === 0 ? 'Customer asked to reschedule' : 'Customer did not turn up', k === 1);
  });

  // Field attendance for the last 7 days; most people are clocked in today.
  for (let dayBack = 6; dayBack >= 0; dayBack--) {
    const dayStart = N - dayBack * DAY - ((N + 5.5 * HOUR) % DAY);
    for (const uid of [...DEMO_IDS.east, ...DEMO_IDS.west]) {
      if (dayBack === 0 && uid === DEMO_IDS.west[2]) continue; // Lakshmi hasn't clocked in today
      if ((dayBack + uid.length) % 6 === 0 && dayBack > 0) continue; // occasional day off
      const inAt = dayStart + 9 * HOUR + Math.floor(rng() * 50) * MIN;
      if (inAt > N) continue;
      at(inAt);
      const api = backend.forUser(uid);
      const p = PROJECTS.find((x) => x.zoneId === (DEMO_IDS.east.includes(uid as never) ? DEMO_IDS.zoneEast : DEMO_IDS.zoneWest))!;
      api.clockIn({ lat: p.lat + 0.01, lng: p.lng - 0.01, accuracy: 25 });
      const outAt = dayStart + 18 * HOUR + Math.floor(rng() * 60) * MIN;
      if (dayBack > 0 && outAt < N) {
        at(outAt);
        api.clockOut();
      }
    }
  }

  // Marketing spend entered by the Super Admin (₹), for cost-per-lead reports
  const sa = backend.forUser(DEMO_IDS.sa1);
  for (let m = 2; m >= 0; m--) {
    const d = new Date(N + 5.5 * HOUR);
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() - m);
    const month = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    at(N - m * 30 * DAY);
    sa.setCampaignSpend(month, { FACEBOOK_ADS: 45000 + m * 5000, GOOGLE_ADS: 60000, PORTAL_99ACRES: 25000, PORTAL_MAGICBRICKS: 22000, PORTAL_HOUSING: 18000 });
  }

  // A fresh burst: new, waiting (breached), escalated, plus one repeat enquiry.
  for (const [ago, idx] of [[2 * HOUR, 0], [40 * MIN, 1], [5 * MIN, 2]] as const) {
    at(N - ago);
    const input = randomLeadInput(PROJECTS, rng);
    input.projectId = PROJECTS[idx].id;
    backend.ingestLead(input);
  }
  at(N - 25 * MIN);
  const state = backend.getState();
  const repeatOf = state.leads.find((l) => l.status === 'CONTACTED' && l.assigneeId) ?? state.leads[0];
  backend.ingestLead(repeatEnquiry(repeatOf, PROJECTS, rng));
  at(N);
}
