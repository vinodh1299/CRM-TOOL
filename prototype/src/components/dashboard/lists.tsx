import { memo } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { AlertTriangle, ArrowRight } from 'lucide-react';
import type { Asset } from '../../mock/types';
import { STATUS_LABEL } from '../../mock/rules';
import { fmtRelative } from '../../lib/format';
import { cx } from '../ui';
import { CardHead, CardLink, EmptyState, GlassCard, itemVariants } from './primitives';
import { LIST_LIMIT, STATUS_COLOR } from './tokens';
import type { TransferItem } from './useDashboardData';

export const ZonesAlert = memo(function ZonesAlert({ zones }: { zones: { id: string; name: string }[] }) {
  if (!zones.length) return null;
  return (
    <motion.div
      variants={itemVariants}
      role="alert"
      className="flex flex-wrap items-center gap-3 rounded-2xl border border-[color-mix(in_srgb,var(--dash-warn)_35%,transparent)] bg-[color-mix(in_srgb,var(--dash-warn)_10%,transparent)] px-6 py-4 text-sm text-[var(--dash-text)] backdrop-blur-xl"
    >
      <AlertTriangle size={18} className="text-[var(--dash-warn)]" aria-hidden />
      <span className="flex-1">
        No Zone Admin in <strong>{zones.map((z) => z.name).join(', ')}</strong>. Assets there can only be assigned by a Super Admin.
      </span>
      <CardLink to="/zones">Assign a Zone Admin</CardLink>
    </motion.div>
  );
});

export const TransfersList = memo(function TransfersList({ items, className }: { items: TransferItem[]; className?: string }) {
  return (
    <GlassCard className={cx('flex flex-col', className)} aria-label="Recent zone transfers">
      <CardHead title="Recent zone transfers" subtitle="Assets moved between zones" />
      {items.length === 0 ? (
        <EmptyState title="No transfers yet" />
      ) : (
        <ul className="flex flex-col gap-1 px-4 pb-4 pt-3">
          {items.slice(0, LIST_LIMIT.transfers).map((t) => (
            <li key={t.id}>
              <Link to={t.assetId ? `/assets/${t.assetId}` : '/assets'} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-2 py-2 hover:bg-[var(--dash-faint)]">
                <span className="font-mono text-xs text-[var(--dash-accent)]">{t.assetCode}</span>
                <span className="flex items-center gap-1.5 text-sm text-[var(--dash-text)]">
                  {t.from} <ArrowRight size={13} className="text-[var(--dash-muted)]" aria-label="to" /> {t.to}
                </span>
                <span className="ml-auto text-xs text-[var(--dash-muted)]">
                  {t.by} · {fmtRelative(t.at)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </GlassCard>
  );
});

export const MyAssetsList = memo(function MyAssetsList({ items, className }: { items: Asset[]; className?: string }) {
  return (
    <GlassCard className={cx('flex flex-col', className)} aria-label="My assets">
      <CardHead title="My assets" subtitle="Most recently updated" action={<CardLink to="/assets">View all</CardLink>} />
      {items.length === 0 ? (
        <EmptyState title="Nothing assigned to you yet">Your Zone Admin will assign assets to you.</EmptyState>
      ) : (
        <ul className="flex flex-col gap-1 px-4 pb-4 pt-3">
          {items.slice(0, LIST_LIMIT.myAssets).map((a) => (
            <li key={a.id}>
              <Link to={`/assets/${a.id}`} className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-[var(--dash-faint)]">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-[var(--dash-text)]">{a.assetName}</span>
                  <span className="block font-mono text-xs text-[var(--dash-muted)]">{a.assetCode}</span>
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--dash-faint)] px-2 py-0.5 text-xs text-[var(--dash-text)]">
                  <span className="h-2 w-2 rounded-full" style={{ background: STATUS_COLOR[a.status] }} aria-hidden />
                  {STATUS_LABEL[a.status]}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </GlassCard>
  );
});
