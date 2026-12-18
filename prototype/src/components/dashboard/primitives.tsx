import { useRef, type CSSProperties, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { motion, useInView } from 'framer-motion';
import { itemVariants } from '../motion';
import { AlertTriangle, Inbox, Moon, Sun, TrendingDown, TrendingUp } from 'lucide-react';
import { cx } from '../ui';
import { CHART, EASE_OUT, MOTION } from './tokens';

export { AnimatedNumber, containerVariants, itemVariants } from '../motion';

interface GlassCardProps {
  children: ReactNode;
  className?: string;
  /** Adds hover lift + glow. */
  interactive?: boolean;
  as?: 'section' | 'div' | 'article';
  'aria-label'?: string;
}

export function GlassCard({ children, className, interactive = true, as = 'section', ...rest }: GlassCardProps) {
  const Comp = motion[as];
  return (
    <Comp
      variants={itemVariants}
      whileHover={interactive ? { y: MOTION.hoverLift } : undefined}
      transition={{ duration: 0.2, ease: EASE_OUT }}
      className={cx(
        'group relative isolate rounded-2xl border border-[var(--dash-border)] bg-[var(--dash-card)] backdrop-blur-xl',
        className,
      )}
      {...rest}
    >
      {interactive && (
        <span
          aria-hidden
          className="pointer-events-none absolute -inset-px -z-10 rounded-2xl opacity-0 shadow-[0_0_0_1px_var(--dash-glow),0_8px_32px_-8px_var(--dash-glow)] transition-opacity duration-300 group-hover:opacity-100 motion-reduce:transition-none"
        />
      )}
      {children}
    </Comp>
  );
}

interface CardHeadProps {
  title: string;
  subtitle?: string;
  action?: ReactNode;
}

export function CardHead({ title, subtitle, action }: CardHeadProps) {
  return (
    <header className="flex items-start justify-between gap-4 px-6 pt-6">
      <div className="min-w-0">
        <h2 className="text-sm font-semibold text-[var(--dash-text)]">{title}</h2>
        {subtitle && <p className="mt-1 text-xs text-[var(--dash-muted)]">{subtitle}</p>}
      </div>
      {action}
    </header>
  );
}

interface ChartCardProps extends CardHeadProps {
  className?: string;
  /** Render prop receives `inView` so charts mount (and animate) once on first sight. */
  children: (inView: boolean) => ReactNode;
  minHeight: number;
  ariaLabel: string;
}

export function ChartCard({ title, subtitle, action, className, children, minHeight, ariaLabel }: ChartCardProps) {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, amount: CHART.inViewAmount });
  return (
    <GlassCard className={cx('flex flex-col', className)} aria-label={ariaLabel}>
      <CardHead title={title} subtitle={subtitle} action={action} />
      <div ref={ref} className="flex-1 px-6 pb-6 pt-4" style={{ minHeight }}>
        {inView ? children(true) : <Skeleton className="h-full w-full" style={{ minHeight }} />}
      </div>
    </GlassCard>
  );
}

export function Skeleton({ className, style }: { className?: string; style?: CSSProperties }) {
  return (
    <div aria-hidden className={cx('relative overflow-hidden rounded-xl bg-[var(--dash-skeleton)]', className)} style={style}>
      <div className="dash-shimmer absolute inset-0 bg-gradient-to-r from-transparent via-[var(--dash-skeleton-shine)] to-transparent" />
    </div>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-8 text-center">
      <span className="grid h-10 w-10 place-items-center rounded-full bg-[var(--dash-faint)] text-[var(--dash-muted)]">
        <Inbox size={18} aria-hidden />
      </span>
      <p className="text-sm font-medium text-[var(--dash-text)]">{title}</p>
      {children && <p className="max-w-xs text-xs text-[var(--dash-muted)]">{children}</p>}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-center gap-3 rounded-2xl border border-[var(--dash-border)] bg-[var(--dash-card)] px-6 py-12 text-center backdrop-blur-xl">
      <span className="grid h-11 w-11 place-items-center rounded-full bg-[var(--dash-faint)] text-[var(--dash-danger)]">
        <AlertTriangle size={20} aria-hidden />
      </span>
      <p className="text-sm font-semibold text-[var(--dash-text)]">The dashboard couldn’t load</p>
      <p className="max-w-md text-xs text-[var(--dash-muted)]">{message}</p>
      {onRetry && (
        <button onClick={onRetry} className="mt-1 rounded-lg border border-[var(--dash-border)] px-4 py-2 text-sm text-[var(--dash-text)] hover:bg-[var(--dash-faint)]">
          Try again
        </button>
      )}
    </div>
  );
}

interface TrendBadgeProps {
  value: number;
  upIsGood?: boolean;
}

export function TrendBadge({ value, upIsGood = true }: TrendBadgeProps) {
  const up = value >= 0;
  const good = up === upIsGood;
  const Icon = up ? TrendingUp : TrendingDown;
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium tabular-nums',
        good ? 'bg-[color-mix(in_srgb,var(--dash-up)_14%,transparent)] text-[var(--dash-up)]' : 'bg-[color-mix(in_srgb,var(--dash-down)_14%,transparent)] text-[var(--dash-down)]',
      )}
    >
      <Icon size={12} aria-hidden />
      {up ? '+' : '−'}
      {Math.abs(value)}%
      <span className="sr-only">{up ? 'increase' : 'decrease'} versus the previous period</span>
    </span>
  );
}

interface SegmentedProps<T extends string | number> {
  options: readonly T[];
  value: T;
  onChange: (v: T) => void;
  format: (v: T) => string;
  label: string;
}

export function Segmented<T extends string | number>({ options, value, onChange, format, label }: SegmentedProps<T>) {
  return (
    <div role="radiogroup" aria-label={label} className="flex rounded-lg border border-[var(--dash-border)] bg-[var(--dash-faint)] p-0.5">
      {options.map((o) => (
        <button
          key={String(o)}
          role="radio"
          aria-checked={o === value}
          onClick={() => onChange(o)}
          className="relative rounded-md px-2.5 py-1 text-xs font-medium text-[var(--dash-muted)] aria-checked:text-[var(--dash-text)]"
        >
          {o === value && (
            <motion.span layoutId={`seg-${label}`} className="absolute inset-0 rounded-md bg-[var(--dash-card-strong)] shadow-sm" transition={{ duration: 0.25, ease: EASE_OUT }} />
          )}
          <span className="relative">{format(o)}</span>
        </button>
      ))}
    </div>
  );
}

export function ThemeToggle({ theme, onToggle }: { theme: 'dark' | 'light'; onToggle: () => void }) {
  return (
    <button
      onClick={onToggle}
      aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
      className="grid h-9 w-9 place-items-center rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] text-[var(--dash-muted)] backdrop-blur-xl transition-colors hover:text-[var(--dash-text)]"
    >
      {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
    </button>
  );
}

export function CardLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="text-xs font-medium text-[var(--dash-accent)] hover:underline">
      {children}
    </Link>
  );
}
