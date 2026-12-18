import { memo } from 'react';
import { Link } from 'react-router-dom';
import type { FollowUpItem } from '../../mock/backend';
import { cx } from '../ui';
import { fmtRelative } from '../../lib/format';
import { CardHead, CardLink, EmptyState, GlassCard } from './primitives';
import { LIST_LIMIT } from './tokens';
import { ContactActions } from '../ContactActions';

interface FollowUpPanelProps {
  overdue: FollowUpItem[];
  today: FollowUpItem[];
  upcoming: FollowUpItem[];
  title?: string;
  className?: string;
  /** Show Call / WhatsApp / Mail shortcuts per asset (employees). */
  showContact?: boolean;
}

type GroupKey = 'overdue' | 'today' | 'upcoming';

const GROUPS: { key: GroupKey; label: string; dot: string }[] = [
  { key: 'overdue', label: 'Overdue', dot: 'bg-[var(--dash-danger)]' },
  { key: 'today', label: 'Today', dot: 'bg-[var(--dash-warn)]' },
  { key: 'upcoming', label: 'Next 7 days', dot: 'bg-[var(--dash-accent)]' },
];

export const FollowUpPanel = memo(function FollowUpPanel({ overdue, today, upcoming, title = 'Follow-ups', className, showContact = false }: FollowUpPanelProps) {
  const groups = { overdue, today, upcoming };
  const total = overdue.length + today.length + upcoming.length;
  return (
    <GlassCard className={cx('flex flex-col', className)} aria-label={`${title}: ${overdue.length} overdue, ${today.length} today, ${upcoming.length} upcoming`}>
      <CardHead title={title} subtitle="Times in IST" action={<CardLink to="/follow-ups">View all</CardLink>} />
      <div className="grid grid-cols-3 gap-2 px-6 pt-4">
        {GROUPS.map((g) => (
          <div key={g.key} className="rounded-xl bg-[var(--dash-faint)] px-3 py-2">
            <div className="flex items-center gap-1.5 text-[11px] text-[var(--dash-muted)]">
              <span className="relative flex h-2 w-2">
                {g.key === 'overdue' && groups.overdue.length > 0 && (
                  <span className={cx('absolute inline-flex h-full w-full rounded-full opacity-75 motion-safe:animate-ping', g.dot)} />
                )}
                <span className={cx('relative inline-flex h-2 w-2 rounded-full', g.dot)} />
              </span>
              {g.label}
            </div>
            <p className="mt-1 text-lg font-semibold tabular-nums text-[var(--dash-text)]">{groups[g.key].length}</p>
          </div>
        ))}
      </div>
      {total === 0 ? (
        <EmptyState title="You’re all caught up">No follow-ups due this week.</EmptyState>
      ) : (
        <ul className="flex flex-col gap-1 px-4 pb-4 pt-3">
          {GROUPS.flatMap((g) => groups[g.key].map((f) => ({ f, g }))).slice(0, LIST_LIMIT.followUps * 2).map(({ f, g }) => (
            <li key={f.activity.id + f.kind} className="flex flex-wrap items-center gap-2 rounded-lg px-2 py-2 transition-colors hover:bg-[var(--dash-faint)]">
              <Link to={`/assets/${f.asset.id}`} className="flex min-w-0 flex-1 items-start gap-3">
                <span className={cx('mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full', g.dot)} aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-[var(--dash-text)]">{f.activity.subject}</span>
                  <span className="block text-xs text-[var(--dash-muted)]">
                    {f.asset.assetCode} · <span className={g.key === 'overdue' ? 'text-[var(--dash-danger)]' : undefined}>{fmtRelative(f.dueAt)}</span>
                    <span className="sr-only"> ({g.label})</span>
                  </span>
                </span>
              </Link>
              {showContact && <ContactActions asset={f.asset} tone="dash" />}
            </li>
          ))}
        </ul>
      )}
    </GlassCard>
  );
});
