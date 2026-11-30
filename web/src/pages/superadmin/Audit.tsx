import { useQuery } from '@tanstack/react-query';
import { api, fmtDateTime } from '../../lib/api';
import { Empty, Spinner } from '../../components/ui';
import ShieldRounded from '@mui/icons-material/ShieldRounded';

interface AuditRow {
  id: string; action: string; entity: string; entityId: string | null; actorName: string;
  actorUsername: string | null; tenantName: string | null; ip: string | null; createdAt: string;
  before: unknown; after: unknown;
}

export default function Audit() {
  const { data, isLoading } = useQuery({ queryKey: ['audit', 100], queryFn: () => api<{ items: AuditRow[] }>('/admin/audit?limit=100'), refetchInterval: 30_000 });
  if (isLoading) return <div className="card"><Spinner /></div>;
  return (
    <div className="card" style={{ padding: 0 }}>
      <div className="card-title" style={{ padding: '16px 20px 0' }}>Append-only audit trail <span className="small muted">every sensitive action · latest 100</span></div>
      {!data?.items.length ? <Empty icon={<ShieldRounded sx={{ fontSize: 44 }} />} title="No audit entries yet" /> : (
        <div className="table-wrap" style={{ border: 'none' }}>
          <table className="tbl">
            <thead><tr><th>When</th><th>Action</th><th>Actor</th><th>Client</th><th>Entity</th><th>IP</th></tr></thead>
            <tbody>
              {data.items.map((a) => (
                <tr key={a.id}>
                  <td className="small muted" style={{ whiteSpace: 'nowrap' }}>{fmtDateTime(a.createdAt)}</td>
                  <td><span className="mono">{a.action}</span></td>
                  <td><div>{a.actorName}</div>{a.actorUsername && <div className="muted small">@{a.actorUsername}</div>}</td>
                  <td className="small">{a.tenantName ?? '—'}</td>
                  <td className="small muted">{a.entity}{a.entityId ? ` · ${a.entityId.slice(0, 12)}…` : ''}</td>
                  <td className="mono small muted">{a.ip ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
