import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import type { PresenceDTO } from '@obcrm/shared';
import { api, timeAgo, ApiError } from '../lib/api';
import { Button, Field, Modal, OnlineDot, Empty, Spinner, useToast } from '../components/ui';
import BadgeRounded from '@mui/icons-material/BadgeRounded';
import PersonAddAltRounded from '@mui/icons-material/PersonAddAltRounded';

type Employee = PresenceDTO & { status: string; id: string };

export default function Employees() {
  const qc = useQueryClient();
  const toast = useToast();
  const [showAdd, setShowAdd] = useState(false);
  const [resetFor, setResetFor] = useState<Employee | null>(null);
  const { data, isLoading } = useQuery({ queryKey: ['employees'], queryFn: () => api<{ items: Employee[] }>('/employees'), refetchInterval: 20_000 });
  const activeCount = data?.items.filter((e) => e.status === 'active').length ?? 0;

  const toggle = useMutation({
    mutationFn: (e: Employee) => api(`/employees/${e.id}`, { method: 'PATCH', body: { status: e.status === 'active' ? 'disabled' : 'active' } }),
    onSuccess: () => { toast.push('Employee updated', 'success'); void qc.invalidateQueries({ queryKey: ['employees'] }); },
    onError: (e) => toast.push(e instanceof ApiError ? e.message : 'Failed', 'error'),
  });

  return (
    <div>
      <div className="row between" style={{ marginBottom: 16 }}>
        <div className="muted">Your plan allows <strong>2 active employees</strong> · {activeCount}/2 in use</div>
        <Button variant="primary" disabled={activeCount >= 2} onClick={() => setShowAdd(true)}><PersonAddAltRounded sx={{ fontSize: 18, mr: 0.6 }} /> Add employee</Button>
      </div>
      {activeCount >= 2 && <div className="alert info">Employee limit reached. Disable one to add another, or contact OnlineBano about higher limits (v2).</div>}
      <div className="card" style={{ padding: 0 }}>
        {isLoading ? <Spinner /> : !data?.items.length ? <Empty icon={<BadgeRounded sx={{ fontSize: 44 }} />} title="No employees yet" sub="Employees claim and work leads. You manage their passwords." /> : (
          <div className="table-wrap" style={{ border: 'none' }}>
            <table className="tbl">
              <thead><tr><th>Employee</th><th>Username</th><th>Status</th><th>Presence</th><th>Last seen</th><th>Actions</th></tr></thead>
              <tbody>
                {data.items.map((e) => (
                  <tr key={e.id}>
                    <td><strong>{e.name}</strong></td>
                    <td className="mono">@{e.username}</td>
                    <td><span className={`badge ${e.status === 'active' ? 'ok' : 'neutral'}`}>{e.status}</span></td>
                    <td><OnlineDot online={e.online && e.status === 'active'} /></td>
                    <td className="muted small">{timeAgo(e.lastSeenAt)}</td>
                    <td>
                      <div className="row" style={{ gap: 6 }}>
                        <Button size="sm" variant="ghost" onClick={() => setResetFor(e)}>Reset password</Button>
                        <Button size="sm" variant={e.status === 'active' ? 'danger' : 'primary'} disabled={toggle.isPending} onClick={() => toggle.mutate(e)}>
                          {e.status === 'active' ? 'Disable' : 'Enable'}
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {showAdd && <AddEmployee onClose={() => setShowAdd(false)} />}
      {resetFor && <ResetPassword employee={resetFor} onClose={() => setResetFor(null)} />}
    </div>
  );
}

function AddEmployee({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [form, setForm] = useState({ name: '', username: '', password: '', confirmPassword: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const add = useMutation({
    mutationFn: () => api('/employees', { method: 'POST', body: form }),
    onSuccess: () => { toast.push('Employee created', 'success'); void qc.invalidateQueries({ queryKey: ['employees'] }); onClose(); },
    onError: (e) => { if (e instanceof ApiError) { setErrors(e.fields ?? {}); if (!e.fields) toast.push(e.message, 'error'); } },
  });
  return (
    <Modal title="Add employee" onClose={onClose}>
      <Field label="Full name" error={errors.name}><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
      <Field label="Username" error={errors.username}><input className="input" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} /></Field>
      <Field label="Password" error={errors.password} hint="Min 8 chars with a letter and a number"><input className="input" type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></Field>
      <Field label="Confirm password" error={errors.confirmPassword}><input className="input" type="password" value={form.confirmPassword} onChange={(e) => setForm({ ...form, confirmPassword: e.target.value })} /></Field>
      <div className="modal-actions">
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant="primary" disabled={add.isPending} onClick={() => add.mutate()}>Create employee</Button>
      </div>
    </Modal>
  );
}

function ResetPassword({ employee, onClose }: { employee: Employee; onClose: () => void }) {
  const toast = useToast();
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const reset = useMutation({
    mutationFn: () => api(`/employees/${employee.id}/reset-password`, { method: 'POST', body: { password } }),
    onSuccess: () => { toast.push('Password reset — employee sessions ended', 'success'); onClose(); },
    onError: (e) => setError(e instanceof ApiError ? (Object.values(e.fields ?? {})[0] ?? e.message) : 'Failed'),
  });
  return (
    <Modal title={`Reset password — ${employee.name}`} onClose={onClose}>
      <div className="alert warn">This immediately signs the employee out of all sessions. Employees cannot change their own password.</div>
      <Field label="New password" error={error} hint="Min 8 chars with a letter and a number">
        <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
      </Field>
      <div className="modal-actions">
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant="primary" disabled={reset.isPending || password.length < 8} onClick={() => reset.mutate()}>Reset &amp; sign out</Button>
      </div>
    </Modal>
  );
}
