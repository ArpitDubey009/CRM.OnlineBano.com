import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api, timeAgo } from '../../lib/api';
import { useTenants } from './Clients';
import { OnlineDot, Skeleton, Empty, ErrorState } from '../../components/ui';
import { ApiError } from '../../lib/api';
import BusinessRounded from '@mui/icons-material/BusinessRounded';
import ShieldRounded from '@mui/icons-material/ShieldRounded';

interface AuditRow { id: string; action: string; actorName: string; tenantName: string | null; createdAt: string }

export default function Overview() {
  const { data: tenants, isLoading, isError, error, refetch } = useTenants();
  const { data: audit } = useQuery({ queryKey: ['audit', 8], queryFn: () => api<{ items: AuditRow[] }>('/admin/audit?limit=8') });
  const { data: health } = useQuery({ queryKey: ['integration-health'], queryFn: () => api<{ jobs: { status: string; count: number }[]; events: { provider: string; status: string; count: number }[] }>('/admin/integration-health') });

  if (isLoading) return <div className="card"><Skeleton rows={6} /></div>;
  if (isError || !tenants) return <div className="card"><ErrorState message={error instanceof ApiError ? error.message : undefined} onRetry={() => void refetch()} /></div>;

  const active = tenants.items.filter((t) => t.status === 'active').length;
  const expiring = tenants.items.filter((t) => !t.expired && t.daysLeft != null && t.daysLeft <= 3 && t.plan !== 'never').length;
  const expired = tenants.items.filter((t) => t.expired && t.plan !== 'never').length;
  const totalLeads = tenants.items.reduce((s, t) => s + t.leadCount, 0);
  const onlineUsers = tenants.items.flatMap((t) => t.users).filter((u) => u.online).length;
  const deadEvents = health?.events.filter((e) => e.status === 'dead').reduce((s, e) => s + e.count, 0) ?? 0;
  const pendingJobs = health?.jobs.filter((j) => j.status === 'pending' || j.status === 'running').reduce((s, j) => s + j.count, 0) ?? 0;

  return (
    <div>
      <div className="grid cols-4">
        <div className="card stat-card"><div className="glow" /><div className="label">Clients</div><div className="value">{tenants.items.length}</div><div className="sub">{active} active</div></div>
        <div className="card stat-card"><div className="glow" style={{ background: 'rgba(217,119,6,0.14)' }} /><div className="label">Expiring ≤ 3 days</div><div className="value" style={{ color: 'var(--warn)' }}>{expiring}</div><div className="sub">{expired} expired</div></div>
        <div className="card stat-card"><div className="glow" style={{ background: 'rgba(37,99,235,0.12)' }} /><div className="label">Total Leads</div><div className="value">{totalLeads}</div><div className="sub">across all clients</div></div>
        <div className="card stat-card"><div className="glow" style={{ background: 'rgba(22,163,74,0.14)' }} /><div className="label">Online Now</div><div className="value" style={{ color: 'var(--ok)' }}>{onlineUsers}</div><div className="sub">{pendingJobs} jobs queued · {deadEvents} dead</div></div>
      </div>

      <div className="grid cols-2" style={{ marginTop: 16 }}>
        <div className="card">
          <div className="card-title">Clients <Link to="/superadmin/clients" className="small">Manage →</Link></div>
          {!tenants.items.length ? <Empty icon={<BusinessRounded sx={{ fontSize: 44 }} />} title="No clients yet" /> : tenants.items.slice(0, 6).map((t) => (
            <div key={t.id} className="row between" style={{ padding: '8px 0', borderBottom: '1px solid var(--border)' }}>
              <span><strong>{t.name}</strong><div className="muted small">{t.employeeCount} employees · {t.leadCount} leads</div></span>
              <span className={`badge ${t.expired && t.plan !== 'never' ? 'danger' : t.status === 'active' ? 'ok' : 'neutral'}`}>
                {t.expired && t.plan !== 'never' ? 'expired' : t.status}
              </span>
            </div>
          ))}
        </div>
        <div className="card">
          <div className="card-title">Recent activity <Link to="/superadmin/audit" className="small">Full audit →</Link></div>
          {!audit?.items.length ? <Empty icon={<ShieldRounded sx={{ fontSize: 44 }} />} title="No activity yet" /> : audit.items.map((a) => (
            <div key={a.id} className="row between" style={{ padding: '7px 0', borderBottom: '1px solid var(--border)' }}>
              <span className="small"><span className="mono">{a.action}</span><div className="muted">{a.actorName}{a.tenantName ? ` · ${a.tenantName}` : ''}</div></span>
              <span className="muted small">{timeAgo(a.createdAt)}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <div className="card-title">Live users</div>
        <div className="row wrap" style={{ gap: 14 }}>
          {tenants.items.flatMap((t) => t.users.map((u) => (
            <span key={u.id} className="row" style={{ gap: 7, padding: '6px 11px', background: 'var(--surface-2)', borderRadius: 20, border: '1px solid var(--border)' }}>
              <OnlineDot online={u.online} /><strong className="small">{u.name}</strong><span className="muted small">{t.name}</span>
            </span>
          )))}
        </div>
      </div>
    </div>
  );
}
