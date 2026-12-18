import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { Link } from 'react-router-dom';
import { AlertTriangle, Target } from 'lucide-react';
import { useApi } from '../mock/store';
import { itemVariants } from '../components/motion';
import { ROLE_LABEL } from '../mock/rules';
import { KpiCard } from '../components/dashboard/KpiCard';
import { HorizontalBars } from '../components/dashboard/HorizontalBars';
import { FollowUpPanel } from '../components/dashboard/FollowUpPanel';
import { ActivityFeed } from '../components/dashboard/ActivityFeed';
import { MyAssetsList, TransfersList, ZonesAlert } from '../components/dashboard/lists';
import { LazyActivityAreaChart, LazyStatusDonut } from '../components/dashboard/LazyCharts';
import { ChartCard, EmptyState, ErrorState, Segmented, ThemeToggle, containerVariants } from '../components/dashboard/primitives';
import { useDashboardData } from '../components/dashboard/useDashboardData';
import { CHART, DEFAULT_RANGE, EASE_OUT, MOTION, RANGES, THEME_STORAGE_KEY, type Range } from '../components/dashboard/tokens';

type Theme = 'dark' | 'light';

function useDashboardTheme(): [Theme, () => void] {
  const [theme, setTheme] = useState<Theme>(() => (localStorage.getItem(THEME_STORAGE_KEY) === 'light' ? 'light' : 'dark'));
  useEffect(() => localStorage.setItem(THEME_STORAGE_KEY, theme), [theme]);
  return [theme, useCallback(() => setTheme((t) => (t === 'dark' ? 'light' : 'dark')), [])];
}

export function DashboardPage() {
  const api = useApi()!;
  const [retryKey, setRetryKey] = useState(0);
  const { data, error } = useDashboardData(api, retryKey);
  const [theme, toggleTheme] = useDashboardTheme();
  const [range, setRange] = useState<Range>(DEFAULT_RANGE);
  const role = api.me().role;
  const leadStats = api.leadStats();

  return (
    <MotionConfig reducedMotion="user">
      <div data-theme={theme} className="dash-theme relative isolate min-h-full overflow-hidden bg-[var(--dash-bg)] text-[var(--dash-text)]">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 -z-10"
          style={{
            background:
              'radial-gradient(60rem 30rem at 0% 0%, var(--dash-bg-glow-1), transparent 60%), radial-gradient(50rem 30rem at 100% 10%, var(--dash-bg-glow-2), transparent 60%)',
          }}
        />
        <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
          <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-[var(--dash-accent)]">{ROLE_LABEL[role]} dashboard</p>
              <h1 className="mt-1 text-2xl font-semibold tracking-tight">{data ? `Good day, ${data.firstName}` : 'Dashboard'}</h1>
              {data && <p className="mt-1 text-sm text-[var(--dash-muted)]">{data.scopeLabel}.</p>}
            </div>
            <ThemeToggle theme={theme} onToggle={toggleTheme} />
          </header>

          {error || !data ? (
            <ErrorState message={error ?? 'No data returned.'} onRetry={() => setRetryKey((k) => k + 1)} />
          ) : (
            <motion.div variants={containerVariants} initial="hidden" animate="show" className="flex flex-col gap-4">
              {data.role === 'SUPER_ADMIN' && <ZonesAlert zones={data.zonesWithoutAdmin} />}
              {(leadStats.needsResponse > 0 || leadStats.open > 0) && (
                <motion.div variants={itemVariants} className="flex flex-wrap items-center gap-3 rounded-2xl border border-[var(--dash-border)] bg-[var(--dash-card)] px-6 py-4 text-sm backdrop-blur-xl">
                  {leadStats.needsResponse > 0 ? <AlertTriangle size={18} className="text-[var(--dash-danger)]" aria-hidden /> : <Target size={18} className="text-[var(--dash-accent)]" aria-hidden />}
                  <span className="flex-1 text-[var(--dash-text)]">
                    <strong>{leadStats.open}</strong> open lead{leadStats.open === 1 ? '' : 's'} · <strong>{leadStats.hot}</strong> hot
                    {leadStats.needsResponse > 0 && (
                      <>
                        {' '}· <strong className="text-[var(--dash-danger)]">{leadStats.needsResponse}</strong> waiting for a first response
                      </>
                    )}
                    {leadStats.newToday > 0 && <> · {leadStats.newToday} new today</>}
                  </span>
                  <Link to={leadStats.needsResponse ? '/leads?bucket=escalated' : '/leads'} className="text-xs font-medium text-[var(--dash-accent)] hover:underline">
                    {leadStats.needsResponse ? 'Respond now' : 'Open leads'}
                  </Link>
                </motion.div>
              )}

              <motion.div variants={containerVariants} className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {data.kpis.map((k) => (
                  <KpiCard key={k.id} kpi={k} />
                ))}
              </motion.div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                <motion.div variants={containerVariants} className="flex flex-col gap-4 lg:col-span-8">
                  <ChartCard
                    title="Activity over time"
                    subtitle="Completed calls, visits, meetings and notes per day"
                    ariaLabel="Activity over time chart"
                    minHeight={CHART.areaHeight}
                    action={<Segmented label="Date range" options={RANGES} value={range} onChange={setRange} format={(r) => `${r}d`} />}
                  >
                    {() => (
                      <AnimatePresence mode="wait" initial={false}>
                        <motion.div key={range} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: MOTION.crossFade, ease: EASE_OUT }}>
                          {data.activityByRange[range].some((p) => p.value) ? (
                            <LazyActivityAreaChart data={data.activityByRange[range]} label={`Activities per day, last ${range} days`} />
                          ) : (
                            <div style={{ height: CHART.areaHeight }} className="grid place-items-center">
                              <EmptyState title={`No activity in the last ${range} days`}>Try a longer range.</EmptyState>
                            </div>
                          )}
                        </motion.div>
                      </AnimatePresence>
                    )}
                  </ChartCard>

                  <motion.div variants={containerVariants} className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <ChartCard title="Assets by status" subtitle="Hover a slice or label to focus" ariaLabel="Assets by status chart" minHeight={CHART.donutSize}>
                      {() => (data.totalAssets ? <LazyStatusDonut data={data.statuses} total={data.totalAssets} /> : <EmptyState title="No assets yet" />)}
                    </ChartCard>
                    {data.bars ? <HorizontalBars title={data.bars.title} subtitle={data.bars.subtitle} data={data.bars.data} /> : <MyAssetsList items={data.myAssets} />}
                  </motion.div>

                  {data.role === 'SUPER_ADMIN' && <TransfersList items={data.transfers} />}
                </motion.div>

                <motion.div variants={containerVariants} className="flex flex-col gap-4 lg:col-span-4">
                  <FollowUpPanel
                    title={data.role === 'EMPLOYEE' ? 'My follow-ups' : 'Follow-ups'}
                    showContact={data.role === 'EMPLOYEE'}
                    overdue={data.followUps.overdue}
                    today={data.followUps.today}
                    upcoming={data.followUps.upcoming}
                  />
                  <ActivityFeed items={data.feed} />
                </motion.div>
              </div>
            </motion.div>
          )}
        </div>
      </div>
    </MotionConfig>
  );
}
