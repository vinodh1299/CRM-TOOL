import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { pageVariants } from './motion';
import { NavLink, useLocation, useNavigate, useOutlet } from 'react-router-dom';
import {
  LayoutDashboard,
  Boxes,
  CalendarClock,
  History,
  Map,
  Users,
  ScrollText,
  FlaskConical,
  LogOut,
  RotateCcw,
  Menu,
  X,
  Repeat,
  Target,
  Route as RouteIcon,
  MapPinned,
  BarChart3,
} from 'lucide-react';
import { ClockWidget } from './visits';
import { backend, resetDemoData, setSession, useApi } from '../mock/store';
import { ROLE_LABEL } from '../mock/rules';
import type { Role } from '../mock/types';
import { Button, Modal, cx, useToast } from './ui';

const NAV: { to: string; label: string; icon: typeof Boxes; roles: Role[] }[] = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, roles: ['SUPER_ADMIN', 'ZONE_ADMIN', 'EMPLOYEE'] },
  { to: '/leads', label: 'Leads', icon: Target, roles: ['SUPER_ADMIN', 'ZONE_ADMIN', 'EMPLOYEE'] },
  { to: '/assets', label: 'Assets', icon: Boxes, roles: ['SUPER_ADMIN', 'ZONE_ADMIN', 'EMPLOYEE'] },
  { to: '/visits', label: 'Site visits', icon: MapPinned, roles: ['SUPER_ADMIN', 'ZONE_ADMIN', 'EMPLOYEE'] },
  { to: '/follow-ups', label: 'Follow-ups', icon: CalendarClock, roles: ['SUPER_ADMIN', 'ZONE_ADMIN', 'EMPLOYEE'] },
  { to: '/reports', label: 'Reports', icon: BarChart3, roles: ['SUPER_ADMIN', 'ZONE_ADMIN', 'EMPLOYEE'] },
  { to: '/my-history', label: 'My activity history', icon: History, roles: ['SUPER_ADMIN', 'ZONE_ADMIN', 'EMPLOYEE'] },
  { to: '/lead-rules', label: 'Lead rules', icon: RouteIcon, roles: ['SUPER_ADMIN', 'ZONE_ADMIN'] },
  { to: '/zones', label: 'Zones', icon: Map, roles: ['SUPER_ADMIN'] },
  { to: '/users', label: 'Users', icon: Users, roles: ['SUPER_ADMIN'] },
  { to: '/audit', label: 'Audit log', icon: ScrollText, roles: ['SUPER_ADMIN', 'ZONE_ADMIN'] },
];

export function Layout() {
  const api = useApi()!;
  const me = api.me();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const fullBleed = pathname === '/';
  const outlet = useOutlet();
  const toast = useToast();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [switchOpen, setSwitchOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);

  const renderNav = (idPrefix: string) => (
    <nav className="flex flex-col gap-0.5 p-3">
      {NAV.filter((n) => n.roles.includes(me.role)).map((n) => (
        <NavLink
          key={n.to}
          to={n.to}
          end={n.to === '/'}
          onClick={() => setMobileOpen(false)}
          className={({ isActive }) =>
            cx(
              'relative flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm font-medium transition-colors',
              isActive ? 'text-teal-900' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
            )
          }
        >
          {({ isActive }) => (
            <>
              {isActive && <motion.span layoutId={`nav-pill-${idPrefix}`} className="absolute inset-0 rounded-md bg-teal-50" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
              <n.icon size={17} className="relative" />
              <span className="relative">{n.label}</span>
            </>
          )}
        </NavLink>
      ))}
      <div className="mt-4 border-t border-slate-200 pt-3">
        <p className="px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Prototype</p>
        <NavLink
          to="/tests"
          onClick={() => setMobileOpen(false)}
          className={({ isActive }) =>
            cx(
              'relative flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm font-medium transition-colors',
              isActive ? 'text-teal-900' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
            )
          }
        >
          {({ isActive }) => (
            <>
              {isActive && <motion.span layoutId={`nav-pill-${idPrefix}`} className="absolute inset-0 rounded-md bg-teal-50" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
              <FlaskConical size={17} className="relative" />
              <span className="relative">Access tests</span>
            </>
          )}
        </NavLink>
      </div>
    </nav>
  );

  const users = backend.getState().users.filter((u) => u.status === 'ACTIVE');

  return (
    <div className="flex h-full">
      <aside className="hidden w-60 shrink-0 flex-col border-r border-slate-200 bg-white lg:flex">
        <Brand />
        {renderNav('desktop')}
      </aside>

      <AnimatePresence>
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <motion.div className="absolute inset-0 bg-slate-900/40" onClick={() => setMobileOpen(false)} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />
          <motion.aside className="absolute inset-y-0 left-0 w-64 bg-white shadow-xl" initial={{ x: '-100%' }} animate={{ x: 0 }} exit={{ x: '-100%' }} transition={{ type: 'spring', stiffness: 400, damping: 40 }}>
            <div className="flex items-center justify-between pr-3">
              <Brand />
              <button onClick={() => setMobileOpen(false)} aria-label="Close menu" className="rounded p-1 text-slate-500 hover:bg-slate-100">
                <X size={18} />
              </button>
            </div>
            {renderNav('mobile')}
          </motion.aside>
        </div>
      )}
      </AnimatePresence>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="bg-amber-50 px-4 py-1.5 text-center text-xs text-amber-900">
          Prototype with dummy data, no database. Changes are saved in this browser only.
        </div>
        <AnimatePresence initial={false}>
          {me.role === 'EMPLOYEE' && api.fieldSettings().requireClockIn && !api.isClockedIn() && (
            <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden bg-teal-700 text-center text-sm text-white">
              <p className="px-4 py-2">Clock in for the day to work on leads and site visits.</p>
            </motion.div>
          )}
        </AnimatePresence>
        <header className="flex h-14 items-center gap-3 border-b border-slate-200 bg-white px-4">
          <button className="rounded p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Open menu">
            <Menu size={20} />
          </button>
          <div className="ml-auto flex items-center gap-2">
            {me.role === 'EMPLOYEE' && <ClockWidget api={api} />}
            <Button size="sm" variant="ghost" onClick={() => setSwitchOpen(true)} title="Sign in as another demo user">
              <Repeat size={15} />
              <span className="hidden sm:inline">Switch user</span>
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setResetOpen(true)} title="Reset demo data">
              <RotateCcw size={15} />
              <span className="hidden sm:inline">Reset data</span>
            </Button>
            <div className="mx-1 hidden h-6 w-px bg-slate-200 sm:block" />
            <div className="text-right leading-tight">
              <p className="text-sm font-medium text-slate-900">{me.fullName}</p>
              <p className="text-xs text-slate-500">
                {ROLE_LABEL[me.role]}
                {me.zoneId && ` · ${api.zoneName(me.zoneId)}`}
              </p>
            </div>
            <Button
              size="sm"
              variant="ghost"
              aria-label="Sign out"
              title="Sign out"
              onClick={() => {
                setSession(null);
                navigate('/');
              }}
            >
              <LogOut size={16} />
            </Button>
          </div>
        </header>
        <main className="min-w-0 flex-1 overflow-y-auto">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={pathname}
              variants={pageVariants}
              initial="hidden"
              animate="show"
              exit="exit"
              className={fullBleed ? 'min-h-full' : 'anim-scope mx-auto max-w-7xl px-4 py-6 sm:px-6'}
            >
              {outlet}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      <Modal open={switchOpen} onClose={() => setSwitchOpen(false)} title="Switch demo user" description="Sign in as someone else to see what their role can see.">
        <ul className="divide-y divide-slate-100">
          {users.map((u) => (
            <li key={u.id}>
              <button
                className={cx('flex w-full items-center justify-between gap-3 px-2 py-2.5 text-left hover:bg-slate-50', u.id === me.id && 'bg-teal-50')}
                onClick={() => {
                  backend.login(u.id);
                  setSession(u.id);
                  setSwitchOpen(false);
                  navigate('/');
                }}
              >
                <span>
                  <span className="block text-sm font-medium text-slate-900">{u.fullName}</span>
                  <span className="block text-xs text-slate-500">{u.designation}</span>
                </span>
                <span className="text-right text-xs text-slate-500">
                  {ROLE_LABEL[u.role]}
                  <br />
                  {u.zoneId ? backend.getState().zones.find((z) => z.id === u.zoneId)?.name : 'All zones'}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </Modal>

      <Modal
        open={resetOpen}
        onClose={() => setResetOpen(false)}
        title="Reset demo data?"
        description="All changes made in this browser are replaced by fresh dummy data."
        footer={
          <>
            <Button onClick={() => setResetOpen(false)}>Cancel</Button>
            <Button
              variant="danger"
              onClick={() => {
                resetDemoData();
                setResetOpen(false);
                toast({ kind: 'ok', text: 'Demo data reset.' });
                navigate('/');
              }}
            >
              Reset data
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-600">You stay signed in as {me.fullName}.</p>
      </Modal>
    </div>
  );
}

function Brand() {
  return (
    <div className="flex h-14 items-center gap-2 px-4">
      <div className="grid h-8 w-8 place-items-center rounded-md bg-teal-700 text-sm font-bold text-white">AM</div>
      <div className="leading-tight">
        <p className="text-sm font-semibold text-slate-900">Asset Manager</p>
        <p className="text-[11px] text-slate-500">Prototype</p>
      </div>
    </div>
  );
}
