// Domain types mirroring spec Section 7.2. In the real system these are Prisma models.

export type Role = 'SUPER_ADMIN' | 'ZONE_ADMIN' | 'EMPLOYEE';
export type UserStatus = 'INVITED' | 'ACTIVE' | 'INACTIVE' | 'LOCKED';
export type ZoneStatus = 'ACTIVE' | 'INACTIVE';
export type AssetStatus =
  | 'NEW'
  | 'IN_ZONE'
  | 'ASSIGNED'
  | 'IN_PROGRESS'
  | 'ON_HOLD'
  | 'RESOLVED'
  | 'CLOSED';
export type AssignmentStatus = 'ACTIVE' | 'CLOSED';
export type AssignmentAction = 'ASSIGN' | 'REASSIGN' | 'UNASSIGN';
export type ActivityType =
  | 'CALL'
  | 'MEETING'
  | 'EMAIL'
  | 'VISIT'
  | 'FOLLOW_UP'
  | 'NOTE'
  | 'STATUS_UPDATE'
  | 'OTHER';
export type ActivityStatus = 'PLANNED' | 'COMPLETED' | 'CANCELLED';
export type ScanStatus = 'PENDING' | 'CLEAN' | 'INFECTED' | 'SKIPPED';

export type PermissionFlag = 'asset.register' | 'asset.edit' | 'document.archive_any';
export type PermissionFlags = Partial<Record<PermissionFlag, boolean>>;

export interface User {
  id: string;
  employeeCode: string;
  fullName: string;
  email: string;
  phone: string;
  role: Role;
  zoneId: string | null;
  designation: string;
  department: string;
  status: UserStatus;
  permissionFlags: PermissionFlags;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface Zone {
  id: string;
  name: string;
  code: string;
  description: string;
  status: ZoneStatus;
  createdAt: string;
}

export interface AssetType {
  id: string;
  name: string;
  active: boolean;
}

export interface Asset {
  id: string;
  assetCode: string;
  assetTypeId: string;
  assetName: string;
  description: string;
  ownerName: string;
  ownerContact: string;
  ownerEmail: string;
  address: string;
  city: string;
  state: string;
  postalCode: string;
  status: AssetStatus;
  statusReason: string | null;
  /** Denormalised cache of the ACTIVE zone assignment (spec 7.1). */
  currentZoneId: string | null;
  /** Denormalised cache of the ACTIVE employee assignment (spec 7.1). */
  currentEmployeeId: string | null;
  version: number;
  archivedAt: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  /** Set when the asset was created by converting a lead (Phase 5). */
  sourceLeadId?: string | null;
}

export interface ZoneAssignment {
  id: string;
  assetId: string;
  zoneId: string;
  assignedBy: string;
  reason: string;
  startedAt: string;
  endedAt: string | null;
  status: AssignmentStatus;
}

export interface EmployeeAssignment {
  id: string;
  assetId: string;
  zoneAssignmentId: string;
  employeeId: string;
  assignedBy: string;
  action: AssignmentAction;
  reason: string;
  startedAt: string;
  endedAt: string | null;
  endedBy: string | null;
  endReason: string | null;
  status: AssignmentStatus;
}

export interface Activity {
  id: string;
  assetId: string;
  authorId: string;
  activityType: ActivityType;
  subject: string;
  description: string;
  activityAt: string;
  nextFollowUpAt: string | null;
  followUpDoneAt: string | null;
  status: ActivityStatus;
  cancelledReason: string | null;
  zoneIdAtCreation: string | null;
  authorZoneId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentMeta {
  id: string;
  assetId: string;
  uploadedBy: string;
  originalFileName: string;
  storageKey: string;
  mimeType: string;
  fileSize: number;
  category: string;
  scanStatus: ScanStatus;
  archivedAt: string | null;
  uploadedAt: string;
}

export interface AuditLog {
  id: number;
  userId: string | null;
  action: string;
  entityType: string;
  entityId: string;
  /** Asset this event relates to, used for the Zone Admin limited view (D9). */
  assetId: string | null;
  previousValues: Record<string, unknown> | null;
  newValues: Record<string, unknown> | null;
  requestId: string;
  createdAt: string;
}


// ---------------- Leads (Phases 1-3 of docs/lead-management-plan.md) ----------------

export type LeadSource =
  | 'PORTAL_99ACRES'
  | 'PORTAL_MAGICBRICKS'
  | 'PORTAL_HOUSING'
  | 'WEBSITE'
  | 'FACEBOOK_ADS'
  | 'GOOGLE_ADS'
  | 'WALK_IN'
  | 'REFERRAL'
  | 'CHANNEL_PARTNER';

export type LeadStatus =
  | 'NEW'
  | 'CONTACTED'
  | 'QUALIFIED'
  | 'VISIT_SCHEDULED'
  | 'VISIT_DONE'
  | 'NEGOTIATION'
  | 'CONVERTED'
  | 'LOST';

export type PropertyType = 'APARTMENT' | 'VILLA' | 'PLOT' | 'COMMERCIAL';

export interface Project {
  id: string;
  name: string;
  location: string;
  zoneId: string;
  propertyType: PropertyType;
  priceFrom: number;
  active: boolean;
  /** Site coordinates for geo-verified visits (dummy values around Bengaluru). */
  lat: number;
  lng: number;
}

export interface LeadRequirement {
  propertyType: PropertyType | null;
  budgetMin: number | null;
  budgetMax: number | null;
  location: string;
}

export interface Lead {
  id: string;
  leadCode: string;
  name: string;
  phone: string;
  email: string;
  source: LeadSource;
  campaign: string;
  projectId: string | null;
  requirement: LeadRequirement;
  status: LeadStatus;
  zoneId: string | null;
  assigneeId: string | null;
  assignedByRuleId: string | null;
  reEnquiryCount: number;
  lastEnquiryAt: string;
  firstContactedAt: string | null;
  lastActivityAt: string;
  nextFollowUpAt: string | null;
  nextFollowUpNote: string;
  lostReason: string | null;
  convertedAssetId: string | null;
  convertedAt: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export type ContactChannel = 'CALL' | 'WHATSAPP' | 'EMAIL';
export type ContactOutcome = 'CONNECTED' | 'NO_ANSWER' | 'CALL_BACK' | 'NOT_INTERESTED' | 'SENT';

export type LeadEventType =
  | 'CREATED'
  | 'RE_ENQUIRY'
  | 'ASSIGNED'
  | 'REASSIGNED'
  | 'MOVED_TO_POOL'
  | 'STATUS'
  | 'CONTACT'
  | 'NOTE'
  | 'FOLLOW_UP_SET'
  | 'FOLLOW_UP_DONE'
  | 'VISIT_SCHEDULED'
  | 'VISIT_CHECK_IN'
  | 'VISIT_COMPLETED'
  | 'VISIT_CANCELLED'
  | 'CONVERTED';

export interface LeadEvent {
  id: string;
  leadId: string;
  type: LeadEventType;
  authorId: string | null;
  at: string;
  data: Record<string, unknown>;
}

export interface RuleConditions {
  sources?: LeadSource[];
  projectIds?: string[];
  budgetMin?: number | null;
  budgetMax?: number | null;
}

export type RuleAction =
  | { type: 'ROUND_ROBIN'; zoneId: string; employeeIds: string[] }
  | { type: 'PERCENT'; zoneId: string; split: { employeeId: string; percent: number }[] }
  | { type: 'USER'; zoneId: string; employeeId: string }
  | { type: 'ZONE_POOL'; zoneId: string };

export interface AssignmentRule {
  id: string;
  name: string;
  order: number;
  active: boolean;
  conditions: RuleConditions;
  action: RuleAction;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export type VisitStatus = 'SCHEDULED' | 'COMPLETED' | 'CANCELLED' | 'NO_SHOW';
export type VisitOutcome = 'INTERESTED' | 'ANOTHER_VISIT' | 'NOT_INTERESTED';

export interface GeoPoint {
  lat: number;
  lng: number;
  accuracy: number;
}

export interface SiteVisit {
  id: string;
  leadId: string;
  projectId: string;
  employeeId: string;
  zoneId: string;
  scheduledAt: string;
  status: VisitStatus;
  checkIn: (GeoPoint & { at: string; distanceM: number; verified: boolean; simulated: boolean }) | null;
  outcome: VisitOutcome | null;
  notes: string;
  cancelReason: string | null;
  createdBy: string;
  createdAt: string;
  completedAt: string | null;
}

export interface AttendanceRecord {
  id: string;
  userId: string;
  zoneId: string | null;
  clockInAt: string;
  clockInLoc: GeoPoint | null;
  clockOutAt: string | null;
}

export interface CampaignSpend {
  id: string;
  source: LeadSource;
  /** YYYY-MM */
  month: string;
  amount: number;
  enteredBy: string;
  updatedAt: string;
}

export interface FieldSettings {
  requireClockIn: boolean;
  geofenceRadiusM: number;
}

export interface DbState {
  users: User[];
  zones: Zone[];
  assetTypes: AssetType[];
  assets: Asset[];
  zoneAssignments: ZoneAssignment[];
  employeeAssignments: EmployeeAssignment[];
  activities: Activity[];
  documents: DocumentMeta[];
  auditLogs: AuditLog[];
  projects: Project[];
  leads: Lead[];
  leadEvents: LeadEvent[];
  assignmentRules: AssignmentRule[];
  /** Round-robin cursors and per-employee counts for percentage splits, keyed by rule. */
  ruleCounters: Record<string, number>;
  siteVisits: SiteVisit[];
  attendance: AttendanceRecord[];
  campaignSpend: CampaignSpend[];
  fieldSettings: FieldSettings;
  seq: { asset: number; audit: number; id: number; request: number; lead: number };
}
