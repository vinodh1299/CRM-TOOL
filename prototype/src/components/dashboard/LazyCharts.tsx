import { lazy, Suspense } from 'react';
import { Skeleton } from './primitives';
import { CHART } from './tokens';
import type { ActivityAreaChartProps, SparklineProps, StatusDonutProps } from './charts';

const loadCharts = () => import('./charts');
const SparklineImpl = lazy(() => loadCharts().then((m) => ({ default: m.Sparkline })));
const AreaImpl = lazy(() => loadCharts().then((m) => ({ default: m.ActivityAreaChart })));
const DonutImpl = lazy(() => loadCharts().then((m) => ({ default: m.StatusDonut })));

export function LazySparkline(props: SparklineProps) {
  return (
    <Suspense fallback={<Skeleton style={{ height: CHART.sparkHeight }} />}>
      <SparklineImpl {...props} />
    </Suspense>
  );
}

export function LazyActivityAreaChart(props: ActivityAreaChartProps) {
  return (
    <Suspense fallback={<Skeleton style={{ height: CHART.areaHeight }} />}>
      <AreaImpl {...props} />
    </Suspense>
  );
}

export function LazyStatusDonut(props: StatusDonutProps) {
  return (
    <Suspense fallback={<Skeleton style={{ height: CHART.donutSize }} />}>
      <DonutImpl {...props} />
    </Suspense>
  );
}
