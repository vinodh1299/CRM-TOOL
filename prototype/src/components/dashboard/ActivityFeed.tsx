import { memo } from 'react';
import { Link } from 'react-router-dom';
import { motion, type Variants } from 'framer-motion';
import { ACTIVITY_LABEL } from '../../mock/rules';
import { fmtDateTime, fmtRelative } from '../../lib/format';
import { cx } from '../ui';
import { CardHead, EmptyState, GlassCard } from './primitives';
import { EASE_OUT, MOTION } from './tokens';
import type { FeedItem } from './useDashboardData';

const list: Variants = { hidden: {}, show: { transition: { staggerChildren: MOTION.stagger, delayChildren: MOTION.stagger * 4 } } };
const row: Variants = {
  hidden: { opacity: 0, x: MOTION.feedSlide },
  show: { opacity: 1, x: 0, transition: { duration: MOTION.enter, ease: EASE_OUT } },
};

export const ActivityFeed = memo(function ActivityFeed({ items, className }: { items: FeedItem[]; className?: string }) {
  return (
    <GlassCard className={cx('flex flex-col', className)} aria-label="Recent activity">
      <CardHead title="Recent activity" subtitle="Latest work logged in your scope" />
      {items.length === 0 ? (
        <EmptyState title="No activity yet">Calls, visits and notes will appear here.</EmptyState>
      ) : (
        <motion.ol variants={list} initial="hidden" animate="show" className="relative flex flex-col px-6 pb-6 pt-4">
          <span aria-hidden className="absolute bottom-8 left-[29px] top-6 w-px bg-[var(--dash-border)]" />
          {items.map((a) => (
            <motion.li key={a.id} variants={row} className="relative flex gap-3 py-2">
              <span aria-hidden className="relative z-10 mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full border-2 border-[var(--dash-accent)] bg-[var(--dash-bg)]" />
              <div className="min-w-0 flex-1">
                <Link to={`/assets/${a.assetId}`} className="block truncate text-sm font-medium text-[var(--dash-text)] hover:underline">
                  {a.subject}
                </Link>
                <p className="mt-0.5 text-xs text-[var(--dash-muted)]">
                  <span className="rounded bg-[var(--dash-faint)] px-1.5 py-px">{ACTIVITY_LABEL[a.type]}</span> {a.assetCode} · {a.author}
                </p>
              </div>
              <time dateTime={a.at} title={fmtDateTime(a.at)} className="shrink-0 text-[11px] text-[var(--dash-muted)]">
                {fmtRelative(a.at)}
              </time>
            </motion.li>
          ))}
        </motion.ol>
      )}
    </GlassCard>
  );
});
