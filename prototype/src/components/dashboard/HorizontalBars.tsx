import { memo, useRef } from 'react';
import { Link } from 'react-router-dom';
import { motion, useInView, useReducedMotion } from 'framer-motion';
import { cx } from '../ui';
import { EmptyState, GlassCard, CardHead } from './primitives';
import { CHART, EASE_OUT, MOTION } from './tokens';
import type { BarDatum } from './useDashboardData';

interface HorizontalBarsProps {
  title: string;
  subtitle?: string;
  data: BarDatum[];
  className?: string;
}

/** Bars grow with scaleX (transform only), staggered, once on first view. */
export const HorizontalBars = memo(function HorizontalBars({ title, subtitle, data, className }: HorizontalBarsProps) {
  const ref = useRef<HTMLUListElement>(null);
  const inView = useInView(ref, { once: true, amount: CHART.inViewAmount });
  const reduce = useReducedMotion();
  const max = Math.max(1, ...data.map((d) => d.value));

  return (
    <GlassCard className={cx('flex flex-col', className)} aria-label={title}>
      <CardHead title={title} subtitle={subtitle} />
      {data.length === 0 ? (
        <EmptyState title="Nothing to show yet" />
      ) : (
        <ul ref={ref} className="flex flex-col gap-4 px-6 pb-6 pt-4" aria-label={`${title}: ${data.map((d) => `${d.label} ${d.value}`).join(', ')}`}>
          {data.map((d, i) => {
            const row = (
              <>
                <div className="mb-2 flex items-baseline justify-between gap-2 text-xs">
                  <span className="truncate font-medium text-[var(--dash-text)]">{d.label}</span>
                  <span className="tabular-nums text-[var(--dash-text)]">{d.value}</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-[var(--dash-faint)]">
                  <motion.div
                    className="h-full origin-left rounded-full bg-gradient-to-r from-[var(--dash-accent)] to-[var(--dash-accent-2)]"
                    style={{ width: `${(d.value / max) * 100}%` }}
                    initial={{ scaleX: reduce ? 1 : 0 }}
                    animate={{ scaleX: inView || reduce ? 1 : 0 }}
                    transition={{ duration: MOTION.barGrow, delay: i * MOTION.stagger, ease: EASE_OUT }}
                  />
                </div>
                {d.note && <p className={cx('mt-1 text-[11px]', d.flag ? 'text-[var(--dash-warn)]' : 'text-[var(--dash-muted)]')}>{d.note}</p>}
              </>
            );
            return (
              <li key={d.id}>
                {d.href ? (
                  <Link to={d.href} className="block rounded-lg outline-offset-4">
                    {row}
                  </Link>
                ) : (
                  row
                )}
              </li>
            );
          })}
        </ul>
      )}
    </GlassCard>
  );
});
