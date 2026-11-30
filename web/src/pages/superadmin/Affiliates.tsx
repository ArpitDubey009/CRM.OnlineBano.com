import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api, fmtDate, ApiError } from '../../lib/api';
import { Button, Empty, Spinner, useToast } from '../../components/ui';
import HandshakeRounded from '@mui/icons-material/HandshakeRounded';
import CheckRounded from '@mui/icons-material/CheckRounded';

interface AffiliateRow { id: string; tenantName: string; contactName: string; email: string; phone: string; company: string | null; notes: string | null; status: string; createdAt: string }

export default function Affiliates() {
  const qc = useQueryClient();
  const toast = useToast();
  const { data, isLoading } = useQuery({ queryKey: ['admin-affiliates'], queryFn: () => api<{ items: AffiliateRow[] }>('/admin/affiliates') });
  const act = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'approve' | 'reject' }) => api(`/admin/affiliates/${id}/${action}`, { method: 'POST', body: {} }),
    onSuccess: (_d, v) => { toast.push(v.action === 'approve' ? 'Affiliate approved' : 'Application rejected', 'success'); void qc.invalidateQueries({ queryKey: ['admin-affiliates'] }); },
    onError: (e) => toast.push(e instanceof ApiError ? e.message : 'Failed', 'error'),
  });
  if (isLoading) return <div className="card"><Spinner /></div>;
  return (
    <div className="card" style={{ padding: 0 }}>
      {!data?.items.length ? <Empty icon={<HandshakeRounded sx={{ fontSize: 44 }} />} title="No affiliate applications yet" sub="Client Admins can apply from their Affiliate Program page." /> : (
        <div className="table-wrap" style={{ border: 'none' }}>
          <table className="tbl">
            <thead><tr><th>Applicant</th><th>Client</th><th>Contact</th><th>Applied</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>
              {data.items.map((a) => (
                <tr key={a.id}>
                  <td><strong>{a.contactName}</strong>{a.company && <div className="muted small">{a.company}</div>}</td>
                  <td>{a.tenantName}</td>
                  <td><div>{a.email}</div><div className="muted small">{a.phone}</div></td>
                  <td className="small muted">{fmtDate(a.createdAt)}</td>
                  <td><span className={`badge ${a.status === 'approved' ? 'ok' : a.status === 'rejected' ? 'danger' : 'warn'}`}>{a.status === 'approved' ? <><CheckRounded sx={{ fontSize: 14, verticalAlign: '-2px', mr: 0.3 }} />Approved</> : a.status}</span></td>
                  <td>
                    {a.status === 'pending' && (
                      <div className="row" style={{ gap: 6 }}>
                        <Button size="sm" variant="primary" disabled={act.isPending} onClick={() => act.mutate({ id: a.id, action: 'approve' })}><CheckRounded sx={{ fontSize: 16, mr: 0.4 }} /> Approve</Button>
                        <Button size="sm" variant="danger" disabled={act.isPending} onClick={() => act.mutate({ id: a.id, action: 'reject' })}>Reject</Button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
