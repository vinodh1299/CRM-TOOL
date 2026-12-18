import { Navigate, Route, Routes } from 'react-router-dom';
import type { ReactNode } from 'react';
import { useApi } from './mock/store';
import type { Role } from './mock/types';
import { Layout } from './components/Layout';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { AssetsPage } from './pages/AssetsPage';
import { AssetFormPage } from './pages/AssetFormPage';
import { AssetDetailPage } from './pages/AssetDetailPage';
import { FollowUpsPage } from './pages/FollowUpsPage';
import { MyHistoryPage } from './pages/MyHistoryPage';
import { ZonesPage } from './pages/ZonesPage';
import { UsersPage } from './pages/UsersPage';
import { AuditPage } from './pages/AuditPage';
import { TestsPage } from './pages/TestsPage';
import { LeadsPage } from './pages/LeadsPage';
import { LeadDetailPage } from './pages/LeadDetailPage';
import { LeadRulesPage } from './pages/LeadRulesPage';
import { SiteVisitsPage } from './pages/SiteVisitsPage';
import { ReportsPage } from './pages/ReportsPage';
import { AppError } from './mock/errors';

function useCurrentUser() {
  const api = useApi();
  if (!api) return null;
  try {
    return api.me();
  } catch (e) {
    if (e instanceof AppError) return null;
    throw e;
  }
}

/** Cosmetic route guard. The backend enforces the real rule on every call. */
function RoleRoute({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const me = useCurrentUser();
  if (!me || !roles.includes(me.role)) return <Navigate to="/" replace />;
  return <>{children}</>;
}

export function App() {
  const me = useCurrentUser();
  if (!me) {
    return (
      <Routes>
        <Route path="*" element={<LoginPage />} />
      </Routes>
    );
  }
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<DashboardPage />} />
        <Route path="assets" element={<AssetsPage />} />
        <Route path="assets/new" element={<AssetFormPage />} />
        <Route path="assets/:id" element={<AssetDetailPage />} />
        <Route path="leads" element={<LeadsPage />} />
        <Route path="leads/:id" element={<LeadDetailPage />} />
        <Route path="lead-rules" element={<RoleRoute roles={['SUPER_ADMIN', 'ZONE_ADMIN']}><LeadRulesPage /></RoleRoute>} />
        <Route path="visits" element={<SiteVisitsPage />} />
        <Route path="reports" element={<ReportsPage />} />
        <Route path="follow-ups" element={<FollowUpsPage />} />
        <Route path="my-history" element={<MyHistoryPage />} />
        <Route path="zones" element={<RoleRoute roles={['SUPER_ADMIN']}><ZonesPage /></RoleRoute>} />
        <Route path="users" element={<RoleRoute roles={['SUPER_ADMIN']}><UsersPage /></RoleRoute>} />
        <Route path="audit" element={<RoleRoute roles={['SUPER_ADMIN', 'ZONE_ADMIN']}><AuditPage /></RoleRoute>} />
        <Route path="tests" element={<TestsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
