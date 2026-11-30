import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api, fmtDateTime, ApiError } from '../../lib/api';
import { Button, Empty, Spinner, ErrorState, useToast } from '../../components/ui';
import CableRounded from '@mui/icons-material/CableRounded';
import CheckCircleRounded from '@mui/icons-material/CheckCircleRounded';
import WarningAmberRounded from '@mui/icons-material/WarningAmberRounded';
import ReplayRounded from '@mui/icons-material/ReplayRounded';

interface HealthData {
  integrations: { id: string; tenantName: string; provider: string; status: string; lastSyncAt: string | null; lastError: string | null }[];
  events: { provider: string; status: string; count: number }[];
  jobs: { status: string; count: number }[];
}
interface DeadEvent { id: string; provider: string; eventId: string; attempts: number; lastError: string | null; receivedAt: string }

export default function Health() {
  const qc = useQueryClient();
  const toast = useToast();
  const { data, isLoading, isError, error, refetch } = useQuery({ queryKey: ['integration-health'], queryFn: () => api<HealthData>('/admin/integration-health'), refetchInterval: 20_000 });
  const { data: dead } = useQuery({ queryKey: ['dead-events'], queryFn: () => api<{ items: DeadEvent[] }>('/admin/dead-events'), refetchInterval: 20_000 });
  const replay = useMutation({
    mutationFn: (id: string) => api(`/admin/dead-events/${id}/replay`, { method: 'POST', body: {} }),
    onSuccess: () => { toast.push('Event requeued for processing', 'success'); void qc.invalidateQueries({ queryKey: ['dead-events'] }); void qc.invalidateQueries({ queryKey: ['integration-health'] }); },
    onError: (e) => toast.push(e instanceof ApiError ? e.message : 'Failed', 'error'),
  });
  const runAlerts = useMutation({
    mutationFn: () => api<{ alerts: number }>('/admin/run-expiry-alerts', { method: 'POST', body: {} }),
    onSuccess: (r) => toast.push(`Expiry job ran — ${r.alerts} alert(s) sent`, 'success'),
  });
  if (isLoading) return <div className="card"><Spinner /></div>;
  if (isError || !data) return <div className="card"><ErrorState message={error instanceof ApiError ? error.message : undefined} onRetry={() => void refetch()} /></div>;
  return (
    <div>
      <div className="row between" style={{ marginBottom: 16 }}>
        <div className="muted">Per-source sync status, queue depth and dead-letter replay.</div>
        <Button variant="ghost" size="sm" disabled={runAlerts.isPending} onClick={() => runAlerts.mutate()}>Run expiry alerts now</Button>
      </div>
      <div className="grid cols-2">
        <div className="card">
          <div className="card-title">Queue &amp; events</div>
          <div className="row wrap" style={{ gap: 10 }}>
            {data.jobs.map((j) => <span key={j.status} className={`badge ${j.status === 'dead' ? 'danger' : j.status === 'pending' ? 'warn' : 'neutral'}`}>{j.status}: {j.count}</span>)}
            {data.events.map((e) => <span key={`${e.provider}-${e.status}`} className={`badge ${e.status === 'dead' ? 'danger' : e.status === 'done' ? 'ok' : 'neutral'}`}>{e.provider}/{e.status}: {e.count}</span>)}
          </div>
        </div>
        <div className="card">
          <div className="card-title">Connected sources</div>
          {!data.integrations.length ? <Empty icon={<CableRounded sx={{ fontSize: 44 }} />} title="No integrations connected" /> : data.integrations.map((i) => (
            <div key={i.id} className="row between" style={{ padding: '7px 0', borderBottom: '1px solid var(--border)' }}>
              <span className="small"><strong>{i.tenantName}</strong> · {i.provider}{i.lastError && <div className="small" style={{ color: 'var(--danger)' }}><WarningAmberRounded sx={{ fontSize: 14, verticalAlign: '-2px', mr: 0.4 }} />{i.lastError}</div>}</span>
              <span className="row" style={{ gap: 8 }}>
                <span className={`badge ${i.status === 'connected' ? 'ok' : i.status === 'error' ? 'danger' : 'neutral'}`}>{i.status}</span>
                <span className="muted small">{i.lastSyncAt ? fmtDateTime(i.lastSyncAt) : 'no sync yet'}</span>
              </span>
            </div>
          ))}
        </div>
      </div>
      <div className="card" style={{ marginTop: 16, padding: 0 }}>
        <div className="card-title" style={{ padding: '16px 20px 0' }}>Dead-letter events <span className="small muted">failed permanently — replay after fixing the cause</span></div>
        {!dead?.items.length ? <Empty icon={<CheckCircleRounded sx={{ fontSize: 44 }} />} title="No dead events" sub="Failed events land here after 8 attempts." /> : (
          <div className="table-wrap" style={{ border: 'none' }}>
            <table className="tbl">
              <thead><tr><th>Provider</th><th>Event</th><th>Attempts</th><th>Error</th><th>Received</th><th></th></tr></thead>
              <tbody>
                {dead.items.map((d) => (
                  <tr key={d.id}>
                    <td><span className="badge neutral">{d.provider}</span></td>
                    <td className="mono small">{d.eventId.slice(0, 26)}…</td>
                    <td>{d.attempts}</td>
                    <td className="small" style={{ color: 'var(--danger)', maxWidth: 280 }}>{d.lastError}</td>
                    <td className="muted small">{fmtDateTime(d.receivedAt)}</td>
                    <td><Button size="sm" variant="primary" disabled={replay.isPending} onClick={() => replay.mutate(d.id)}><ReplayRounded sx={{ fontSize: 16, mr: 0.5 }} /> Replay</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
