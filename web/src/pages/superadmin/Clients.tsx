import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { PLAN_LABELS, SUBSCRIPTION_PLANS, type SubscriptionPlan } from '@obcrm/shared';
import { api, fmtDate, ApiError } from '../../lib/api';
import { Button, Field, Modal, OnlineDot, Empty, Spinner, useToast } from '../../components/ui';
import BusinessRounded from '@mui/icons-material/BusinessRounded';
import AddRounded from '@mui/icons-material/AddRounded';

interface TenantRow {
  id: string; name: string; status: string; adminName: string | null; adminUsername: string | null;
  plan: SubscriptionPlan | null; expiresAt: string | null; daysLeft: number | null; expired: boolean;
  employeeCount: number; leadCount: number; createdAt: string;
  users: { id: string; name: string; username: string; role: string; status: string; online: boolean }[];
}

export function useTenants() {
  return useQuery({ queryKey: ['tenants'], queryFn: () => api<{ items: TenantRow[] }>('/admin/tenants'), refetchInterval: 25_000 });
}

export default function Clients() {
  const qc = useQueryClient();
  const toast = useToast();
  const { data, isLoading } = useTenants();
  const [showCreate, setShowCreate] = useState(false);
  const [extendFor, setExtendFor] = useState<TenantRow | null>(null);
  const [detail, setDetail] = useState<TenantRow | null>(null);

  const act = useMutation({
    mutationFn: ({ id, action }: { id: string; action: string }) => api(`/admin/tenants/${id}/${action}`, { method: 'POST', body: {} }),
    onSuccess: (_d, v) => { toast.push(v.action === 'suspend' ? 'Client suspended — sessions ended' : 'Client reactivated', 'success'); void qc.invalidateQueries({ queryKey: ['tenants'] }); },
    onError: (e) => toast.push(e instanceof ApiError ? e.message : 'Failed', 'error'),
  });

  if (isLoading) return <div className="card"><Spinner /></div>;

  return (
    <div>
      <div className="row between" style={{ marginBottom: 16 }}>
        <div className="muted">{data?.items.length ?? 0} client{data?.items.length === 1 ? '' : 's'} · subscriptions, users and live status</div>
        <Button variant="primary" onClick={() => setShowCreate(true)}><AddRounded sx={{ fontSize: 18, mr: 0.5 }} /> New client</Button>
      </div>
      <div className="card" style={{ padding: 0 }}>
        {!data?.items.length ? <Empty icon={<BusinessRounded sx={{ fontSize: 44 }} />} title="No clients yet" sub="Create your first client Admin account." /> : (
          <div className="table-wrap" style={{ border: 'none' }}>
            <table className="tbl">
              <thead><tr><th>Client</th><th>Admin</th><th>Plan</th><th>Expiry</th><th>Users</th><th>Leads</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>
                {data.items.map((t) => (
                  <tr key={t.id} className="clickable" onClick={() => setDetail(t)}>
                    <td><strong>{t.name}</strong></td>
                    <td><div>{t.adminName}</div><div className="muted mono">@{t.adminUsername}</div></td>
                    <td>{t.plan ? PLAN_LABELS[t.plan] : '—'}</td>
                    <td>
                      {t.plan === 'never' ? <span className="badge ok">Never</span> : t.expired ? <span className="badge danger">Expired</span> : (
                        <span className={t.daysLeft != null && t.daysLeft <= 3 ? 'badge warn' : 'small'}>
                          {fmtDate(t.expiresAt)}{t.daysLeft != null && t.daysLeft <= 3 ? ` · ${t.daysLeft}d left` : ''}
                        </span>
                      )}
                    </td>
                    <td>{t.employeeCount}/2 <span className="muted small">employees</span></td>
                    <td>{t.leadCount}</td>
                    <td><span className={`badge ${t.status === 'active' ? 'ok' : 'danger'}`}>{t.status}</span></td>
                    <td onClick={(e) => e.stopPropagation()}>
                      <div className="row" style={{ gap: 5 }}>
                        <Button size="sm" variant="ghost" onClick={() => setExtendFor(t)}>Extend</Button>
                        {t.status === 'active'
                          ? <Button size="sm" variant="danger" onClick={() => { if (confirm(`Suspend ${t.name}? All their sessions end immediately.`)) act.mutate({ id: t.id, action: 'suspend' }); }}>Suspend</Button>
                          : <Button size="sm" variant="primary" onClick={() => act.mutate({ id: t.id, action: 'reactivate' })}>Reactivate</Button>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {showCreate && <CreateClient onClose={() => setShowCreate(false)} />}
      {extendFor && <ExtendModal tenant={extendFor} onClose={() => setExtendFor(null)} />}
      {detail && (
        <Modal title={detail.name} onClose={() => setDetail(null)}>
          <div className="small muted" style={{ marginBottom: 10 }}>Created {fmtDate(detail.createdAt)} · {detail.leadCount} leads</div>
          {detail.users.map((u) => (
            <div key={u.id} className="row between" style={{ padding: '8px 0', borderBottom: '1px solid var(--border)' }}>
              <span><strong>{u.name}</strong> <span className="muted small">@{u.username} · {u.role}</span></span>
              <span className="row" style={{ gap: 8 }}>
                <span className={`badge ${u.status === 'active' ? 'ok' : 'neutral'}`}>{u.status}</span>
                <OnlineDot online={u.online} />
              </span>
            </div>
          ))}
        </Modal>
      )}
    </div>
  );
}

function CreateClient({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [form, setForm] = useState({ name: '', adminName: '', username: '', password: '', confirmPassword: '', plan: '1y' as SubscriptionPlan });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const create = useMutation({
    mutationFn: () => api('/admin/tenants', { method: 'POST', body: form }),
    onSuccess: () => { toast.push('Client created — the Admin can log in now', 'success'); void qc.invalidateQueries({ queryKey: ['tenants'] }); onClose(); },
    onError: (e) => { if (e instanceof ApiError) { setErrors(e.fields ?? {}); if (!e.fields) toast.push(e.message, 'error'); } },
  });
  return (
    <Modal title="New client (Admin account)" onClose={onClose}>
      <Field label="Business name" error={errors.name}><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
      <Field label="Admin full name" error={errors.adminName}><input className="input" value={form.adminName} onChange={(e) => setForm({ ...form, adminName: e.target.value })} /></Field>
      <Field label="UserName" error={errors.username}><input className="input" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} /></Field>
      <Field label="Password" error={errors.password}><input className="input" type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></Field>
      <Field label="Confirm Password" error={errors.confirmPassword}><input className="input" type="password" value={form.confirmPassword} onChange={(e) => setForm({ ...form, confirmPassword: e.target.value })} /></Field>
      <Field label="Plan">
        <select className="input" value={form.plan} onChange={(e) => setForm({ ...form, plan: e.target.value as SubscriptionPlan })}>
          {SUBSCRIPTION_PLANS.map((p) => <option key={p} value={p}>{PLAN_LABELS[p]}</option>)}
        </select>
      </Field>
      <div className="modal-actions">
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant="primary" disabled={create.isPending} onClick={() => create.mutate()}>Create client</Button>
      </div>
    </Modal>
  );
}

function ExtendModal({ tenant, onClose }: { tenant: TenantRow; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [plan, setPlan] = useState<SubscriptionPlan>('1y');
  const extend = useMutation({
    mutationFn: () => api(`/admin/tenants/${tenant.id}/extend-subscription`, { method: 'POST', body: { plan } }),
    onSuccess: () => { toast.push('Subscription extended', 'success'); void qc.invalidateQueries({ queryKey: ['tenants'] }); onClose(); },
    onError: (e) => toast.push(e instanceof ApiError ? e.message : 'Failed', 'error'),
  });
  return (
    <Modal title={`Extend subscription — ${tenant.name}`} onClose={onClose}>
      <p className="muted small">Current: {tenant.plan ? PLAN_LABELS[tenant.plan] : '—'} · expires {tenant.plan === 'never' ? 'never' : fmtDate(tenant.expiresAt)}. Extension adds time from the later of today or current expiry.</p>
      <Field label="Add plan duration">
        <select className="input" value={plan} onChange={(e) => setPlan(e.target.value as SubscriptionPlan)}>
          {SUBSCRIPTION_PLANS.map((p) => <option key={p} value={p}>{PLAN_LABELS[p]}</option>)}
        </select>
      </Field>
      <div className="modal-actions">
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant="primary" disabled={extend.isPending} onClick={() => extend.mutate()}>Extend</Button>
      </div>
    </Modal>
  );
}
