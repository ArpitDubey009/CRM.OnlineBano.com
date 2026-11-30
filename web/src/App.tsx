import { lazy, Suspense, type ReactNode } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from './lib/auth';
import { Layout } from './components/Layout';
import { Spinner } from './components/ui';

const Login = lazy(() => import('./pages/Login'));
const Dashboard = lazy(() => import('./pages/Dashboard'));
const Leads = lazy(() => import('./pages/Leads'));
const Employees = lazy(() => import('./pages/Employees'));
const Integrations = lazy(() => import('./pages/Integrations'));
const Import = lazy(() => import('./pages/Import'));
const Affiliate = lazy(() => import('./pages/Affiliate'));
const Settings = lazy(() => import('./pages/Settings'));
const SaOverview = lazy(() => import('./pages/superadmin/Overview'));
const SaClients = lazy(() => import('./pages/superadmin/Clients'));
const SaAffiliates = lazy(() => import('./pages/superadmin/Affiliates'));
const SaHealth = lazy(() => import('./pages/superadmin/Health'));
const SaAudit = lazy(() => import('./pages/superadmin/Audit'));

function Guard({ roles, title, children }: { roles: string[]; title: string; children: ReactNode }) {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <div style={{ paddingTop: 120 }}><Spinner /></div>;
  if (!user) return <Navigate to="/login" state={{ from: loc.pathname }} replace />;
  if (!roles.includes(user.role)) {
    return <Navigate to={user.role === 'superadmin' ? '/superadmin' : user.role === 'admin' ? '/app' : '/app/leads'} replace />;
  }
  return <Layout title={title}><Suspense fallback={<Spinner />}>{children}</Suspense></Layout>;
}

function Home() {
  const { user, loading } = useAuth();
  if (loading) return <div style={{ paddingTop: 120 }}><Spinner /></div>;
  if (!user) return <Navigate to="/login" replace />;
  return <Navigate to={user.role === 'superadmin' ? '/superadmin' : user.role === 'admin' ? '/app' : '/app/leads'} replace />;
}

export default function App() {
  return (
    <BrowserRouter>
      <Suspense fallback={<div style={{ paddingTop: 120 }}><Spinner /></div>}>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/" element={<Home />} />
          {/* Admin + Employee */}
          <Route path="/app" element={<Guard roles={['admin']} title="Dashboard"><Dashboard /></Guard>} />
          <Route path="/app/leads" element={<Guard roles={['admin', 'employee']} title="Leads"><Leads /></Guard>} />
          <Route path="/app/my" element={<Guard roles={['admin', 'employee']} title="My Leads"><Leads mineOnly /></Guard>} />
          <Route path="/app/employees" element={<Guard roles={['admin']} title="Employees"><Employees /></Guard>} />
          <Route path="/app/integrations" element={<Guard roles={['admin']} title="Integrations"><Integrations /></Guard>} />
          <Route path="/app/import" element={<Guard roles={['admin']} title="CSV Import"><Import /></Guard>} />
          <Route path="/app/affiliate" element={<Guard roles={['admin']} title="Affiliate Program"><Affiliate /></Guard>} />
          <Route path="/app/settings" element={<Guard roles={['admin']} title="Settings"><Settings /></Guard>} />
          {/* SuperAdmin */}
          <Route path="/superadmin" element={<Guard roles={['superadmin']} title="SuperAdmin Overview"><SaOverview /></Guard>} />
          <Route path="/superadmin/clients" element={<Guard roles={['superadmin']} title="Clients"><SaClients /></Guard>} />
          <Route path="/superadmin/affiliates" element={<Guard roles={['superadmin']} title="Affiliate Applications"><SaAffiliates /></Guard>} />
          <Route path="/superadmin/integrations" element={<Guard roles={['superadmin']} title="Integration Health"><SaHealth /></Guard>} />
          <Route path="/superadmin/audit" element={<Guard roles={['superadmin']} title="Audit Log"><SaAudit /></Guard>} />
          <Route path="*" element={<Home />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
