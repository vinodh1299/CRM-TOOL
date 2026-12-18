/**
 * Recharts-based charts. Loaded lazily (see LazyCharts.tsx) so recharts stays
 * out of the initial bundle.
 */
import { useId, useMemo, useState } from 'react';
import { useReducedMotion } from 'framer-motion';
import { Area, AreaChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { SeriesPoint, StatusDatum } from './useDashboardData';
import { CHART, MOTION } from './tokens';

const tooltipStyle = {
  background: 'var(--dash-tooltip)',
  border: '1px solid var(--dash-border)',
  borderRadius: 12,
  color: 'var(--dash-text)',
  fontSize: 12,
  backdropFilter: 'blur(12px)',
  boxShadow: '0 8px 24px -8px rgba(0,0,0,0.35)',
};

function useChartAnimation() {
  const reduce = useReducedMotion();
  return {
    isAnimationActive: !reduce,
    animationDuration: MOTION.chartMs,
    animationBegin: MOTION.chartBeginMs,
    animationEasing: 'ease-out' as const,
  };
}

export interface SparklineProps {
  data: number[];
  color?: string;
  label: string;
}

export function Sparkline({ data, color = 'var(--dash-accent)', label }: SparklineProps) {
  const anim = useChartAnimation();
  const points = useMemo(() => data.map((value, i) => ({ i, value })), [data]);
  return (
    <div role="img" aria-label={`${label}: ${data.join(', ')}`} style={{ height: CHART.sparkHeight }}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={points} margin={{ top: 4, right: 2, bottom: 4, left: 2 }}>
          <YAxis hide domain={['dataMin', 'dataMax']} />
          <Line type="monotone" dataKey="value" stroke={color} strokeWidth={2} dot={false} {...anim} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export interface ActivityAreaChartProps {
  data: SeriesPoint[];
  label: string;
}

export function ActivityAreaChart({ data, label }: ActivityAreaChartProps) {
  const anim = useChartAnimation();
  const gradientId = useId().replace(/:/g, '');
  const total = data.reduce((a, b) => a + b.value, 0);
  const peak = data.reduce((m, p) => (p.value > m.value ? p : m), data[0]);
  return (
    <figure>
      <div role="img" aria-label={`${label}. ${total} activities in total; busiest day ${peak?.label} with ${peak?.value}.`} style={{ height: CHART.areaHeight }}>
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -16 }}>
            <defs>
              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--dash-accent)" stopOpacity={0.45} />
                <stop offset="100%" stopColor="var(--dash-accent-2)" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke="var(--dash-faint)" />
            <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: 'var(--dash-muted)', fontSize: 11 }} minTickGap={24} />
            <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fill: 'var(--dash-muted)', fontSize: 11 }} width={40} />
            <Tooltip
              contentStyle={tooltipStyle}
              labelStyle={{ color: 'var(--dash-muted)' }}
              itemStyle={{ color: 'var(--dash-text)' }}
              cursor={{ stroke: 'var(--dash-border)' }}
              formatter={(v) => [v, 'Activities']}
            />
            <Area type="monotone" dataKey="value" stroke="var(--dash-accent)" strokeWidth={2} fill={`url(#${gradientId})`} {...anim} />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <figcaption className="sr-only">
        {label}: {data.filter((d) => d.value).map((d) => `${d.label} ${d.value}`).join(', ') || 'no activity'}
      </figcaption>
    </figure>
  );
}

export interface StatusDonutProps {
  data: StatusDatum[];
  total: number;
}

export function StatusDonut({ data, total }: StatusDonutProps) {
  const anim = useChartAnimation();
  const [active, setActive] = useState<number | null>(null);
  const focused = active !== null ? data[active] : null;
  return (
    <div className="flex flex-col items-center gap-6">
      <div
        role="img"
        aria-label={`Assets by status, ${total} total: ${data.map((d) => `${d.label} ${d.value}`).join(', ')}`}
        className="relative shrink-0"
        style={{ width: CHART.donutSize, height: CHART.donutSize }}
      >
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={data}
              dataKey="value"
              nameKey="label"
              innerRadius={CHART.donutInner}
              outerRadius={CHART.donutOuter}
              paddingAngle={CHART.donutPadAngle}
              startAngle={90}
              endAngle={-270}
              stroke="none"
              onMouseEnter={(_, i) => setActive(i)}
              onMouseLeave={() => setActive(null)}
              {...anim}
            >
              {data.map((d, i) => (
                <Cell key={d.status} fill={d.color} fillOpacity={active === null || active === i ? 1 : 0.3} style={{ transition: 'fill-opacity 200ms', outline: 'none' }} />
              ))}
            </Pie>
          </PieChart>
        </ResponsiveContainer>
        <div aria-hidden className="pointer-events-none absolute inset-0 grid place-items-center text-center">
          <div>
            <p className="text-2xl font-semibold tabular-nums text-[var(--dash-text)]">{focused ? focused.value : total}</p>
            <p className="text-xs text-[var(--dash-muted)]">{focused ? focused.label : 'Total assets'}</p>
          </div>
        </div>
      </div>
      <ul className="grid w-full grid-cols-2 gap-x-4 gap-y-2">
        {data.map((d, i) => (
          <li key={d.status}>
            <button
              type="button"
              onMouseEnter={() => setActive(i)}
              onMouseLeave={() => setActive(null)}
              onFocus={() => setActive(i)}
              onBlur={() => setActive(null)}
              className="flex w-full items-center gap-2 rounded-md px-1 py-0.5 text-left text-xs transition-opacity"
              style={{ opacity: active === null || active === i ? 1 : 0.5 }}
            >
              <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: d.color }} aria-hidden />
              <span className="flex-1 truncate text-[var(--dash-muted)]">{d.label}</span>
              <span className="font-medium tabular-nums text-[var(--dash-text)]">{d.value}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
