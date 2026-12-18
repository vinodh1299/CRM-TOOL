import type { AssetStatus, Role, User, Asset, ActivityType } from './types';

/**
 * Asset status transition table (spec 4.1, D5). Assignment actions move
 * NEW -> IN_ZONE -> ASSIGNED automatically; these are the manual transitions.
 * CLOSED -> (re-open) goes to IN_PROGRESS if someone holds the asset, else IN_ZONE.
 */
export const TRANSITIONS: Record<AssetStatus, AssetStatus[]> = {
  NEW: [],
  IN_ZONE: [],
  ASSIGNED: ['IN_PROGRESS', 'ON_HOLD'],
  IN_PROGRESS: ['ON_HOLD', 'RESOLVED'],
  ON_HOLD: ['IN_PROGRESS'],
  RESOLVED: ['IN_PROGRESS', 'CLOSED'],
  CLOSED: ['IN_PROGRESS', 'IN_ZONE'],
};

export const EMPLOYEE_ALLOWED_TARGETS: AssetStatus[] = ['IN_PROGRESS', 'ON_HOLD', 'RESOLVED'];

/** Statuses whose transition needs a reason (spec 4.1: hold, close, re-open). */
export function transitionNeedsReason(from: AssetStatus, to: AssetStatus): boolean {
  return to === 'ON_HOLD' || to === 'CLOSED' || from === 'CLOSED';
}

export function allowedTransitions(actor: User, asset: Asset): AssetStatus[] {
  let targets = TRANSITIONS[asset.status];
  if (asset.status === 'CLOSED') {
    targets = asset.currentEmployeeId ? ['IN_PROGRESS'] : ['IN_ZONE'];
  }
  if (actor.role === 'EMPLOYEE') {
    if (asset.status === 'CLOSED') return [];
    targets = targets.filter((t) => EMPLOYEE_ALLOWED_TARGETS.includes(t));
  }
  return targets;
}

/** Activity edit window (D10). */
export const ACTIVITY_EDIT_WINDOW_MS = 24 * 60 * 60 * 1000;
/** Document archive window for employees (own uploads). */
export const DOCUMENT_ARCHIVE_WINDOW_MS = 24 * 60 * 60 * 1000;
/** Completed Call/Meeting/Visit/Email can't be more than 7 days in the future (6.2). */
export const COMPLETED_TYPES_MAX_FUTURE_MS = 7 * 24 * 60 * 60 * 1000;
export const COMPLETED_TYPES: ActivityType[] = ['CALL', 'MEETING', 'VISIT', 'EMAIL'];

/** Signed download URL lifetime (8.5). */
export const SIGNED_URL_TTL_MS = 60 * 1000;

/** Upload rules (D12). */
export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
export const ALLOWED_EXTENSIONS = ['pdf', 'jpg', 'jpeg', 'png', 'docx', 'xlsx'] as const;

export const ROLE_LABEL: Record<Role, string> = {
  SUPER_ADMIN: 'Super Admin',
  ZONE_ADMIN: 'Zone Admin',
  EMPLOYEE: 'Employee',
};

export const STATUS_LABEL: Record<AssetStatus, string> = {
  NEW: 'New',
  IN_ZONE: 'In zone pool',
  ASSIGNED: 'Assigned',
  IN_PROGRESS: 'In progress',
  ON_HOLD: 'On hold',
  RESOLVED: 'Resolved',
  CLOSED: 'Closed',
};

export const ACTIVITY_LABEL: Record<ActivityType, string> = {
  CALL: 'Call',
  MEETING: 'Meeting',
  EMAIL: 'Email',
  VISIT: 'Visit',
  FOLLOW_UP: 'Follow-up',
  NOTE: 'Note',
  STATUS_UPDATE: 'Status update',
  OTHER: 'Other',
};

/** Checks a file's first bytes against its extension (8.5: magic bytes, not just extension). */
export function magicBytesMatch(ext: string, head: Uint8Array): boolean {
  const starts = (...b: number[]) => b.every((v, i) => head[i] === v);
  switch (ext) {
    case 'pdf':
      return starts(0x25, 0x50, 0x44, 0x46); // %PDF
    case 'png':
      return starts(0x89, 0x50, 0x4e, 0x47);
    case 'jpg':
    case 'jpeg':
      return starts(0xff, 0xd8, 0xff);
    case 'docx':
    case 'xlsx':
      return starts(0x50, 0x4b, 0x03, 0x04); // zip container
    default:
      return false;
  }
}
