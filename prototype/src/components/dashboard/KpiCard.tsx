import { memo } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import { cx } from '../ui';
import { AnimatedNumber, GlassCard, TrendBadge } from './primitives';
import { LazySparkline } from './LazyCharts';
import type { KpiDatum } from './useDashboardData';

const TONE_TEXT: Record<NonNullable<KpiDatum['tone']>, string> = {
  default: 'text-[var(--dash-text)]',
  warn: 'text-[var(--dash-warn)]',
  danger: 'text-[var(--dash-danger)]',
};

const TONE_LINE: Record<NonNullable<KpiDatum['tone']>, string> = {
  default: 'var(--dash-accent)',
  warn: 'var(--dash-warn)',
  danger: 'var(--dash-danger)',
};

export const KpiCard = memo(function KpiCard({ kpi }: { kpi: KpiDatum }) {
  const tone = kpi.tone ?? 'default';
  return (
    <GlassCard as="article" className="flex flex-col gap-4 p-6" aria-label={`${kpi.label}: ${kpi.value}`}>
      <div className="flex items-start justify-between gap-2">
        <h3 className="text-xs font-medium text-[var(--dash-muted)]">{kpi.label}</h3>
        {kpi.href && (
          <Link to={kpi.href} aria-label={`Open ${kpi.label}`} className="-m-1 rounded-md p-1 text-[var(--dash-muted)] opacity-0 transition-opacity hover:text-[var(--dash-text)] focus-visible:opacity-100 group-hover:opacity-100">
            <ArrowUpRight size={16} />
          </Link>
        )}
      </div>
      <div className="flex items-end justify-between gap-2">
        <p className={cx('text-3xl font-semibold leading-none tracking-tight', TONE_TEXT[tone])}>
          <AnimatedNumber value={kpi.value} />
        </p>
        {kpi.trend !== undefined && kpi.trend !== null && <TrendBadge value={kpi.trend} upIsGood={kpi.upIsGood} />}
      </div>
      {kpi.series && kpi.series.length > 1 ? (
        <LazySparkline data={kpi.series} color={TONE_LINE[tone]} label={kpi.seriesLabel ?? kpi.label} />
      ) : (
        <div className="h-9" aria-hidden />
      )}
      {kpi.hint && <p className="-mt-2 text-xs text-[var(--dash-muted)]">{kpi.hint}</p>}
    </GlassCard>
  );
});
