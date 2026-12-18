import type { AssetStatus } from '../../mock/types';

/** Motion timings (seconds unless noted). */
export const MOTION = {
  stagger: 0.06,
  rise: 12,
  enter: 0.45,
  hoverLift: -2,
  chartMs: 900,
  chartBeginMs: 100,
  countUp: 1,
  barGrow: 0.8,
  crossFade: 0.25,
  feedSlide: 16,
} as const;

export const EASE_OUT = [0.16, 1, 0.3, 1] as const;

/** Chart geometry. */
export const CHART = {
  areaHeight: 240,
  donutSize: 200,
  donutInner: 62,
  donutOuter: 88,
  donutPadAngle: 2,
  sparkHeight: 36,
  sparkDays: 14,
  inViewAmount: 0.3,
} as const;

export const RANGES = [7, 30, 90] as const;
export type Range = (typeof RANGES)[number];
export const DEFAULT_RANGE: Range = 30;

export const LIST_LIMIT = { feed: 6, followUps: 4, transfers: 5, myAssets: 5 } as const;

export const THEME_STORAGE_KEY = 'ams-dashboard-theme';

/**
 * Okabe-Ito palette: distinguishable with the common colour-vision deficiencies.
 * Every use is paired with a text label, so colour is never the only cue.
 */
export const STATUS_COLOR: Record<AssetStatus, string> = {
  NEW: '#9aa3b5',
  IN_ZONE: '#56B4E9',
  ASSIGNED: '#0072B2',
  IN_PROGRESS: '#E69F00',
  ON_HOLD: '#D55E00',
  RESOLVED: '#009E73',
  CLOSED: '#CC79A7',
};

export const STATUS_ORDER: AssetStatus[] = ['NEW', 'IN_ZONE', 'ASSIGNED', 'IN_PROGRESS', 'ON_HOLD', 'RESOLVED', 'CLOSED'];

export const DAY_MS = 86_400_000;
