import { useState, useEffect } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Button, Field, useToast } from '../components/ui';

export default function Settings() {
  const { user } = useAuth();
  const toast = useToast();
  const { data } = useQuery({ queryKey: ['settings'], queryFn: () => api<{ settings: Record<string, string> }>('/settings') });
  const [retention, setRetention] = useState('24');
  useEffect(() => { if (data) setRetention(data.settings.retention_months ?? '24'); }, [data]);
  const save = useMutation({
    mutationFn: () => api('/settings', { method: 'PATCH', body: { retention_months: Number(retention) } }),
    onSuccess: () => toast.push('Settings saved', 'success'),
    onError: (e) => toast.push(e instanceof ApiError ? e.message : 'Failed', 'error'),
  });
  return (
    <div className="grid cols-2">
      <div className="card">
        <div className="card-title">Data retention (DPDP)</div>
        <p className="muted small">Leads older than this are automatically purged. Raw webhook payloads are kept 30 days; audit logs 12 months. Data principals can request export/erasure from any lead's detail page.</p>
        <Field label="Keep leads for (months)" hint="Allowed range: 6–36 months">
          <input className="input" type="number" min={6} max={36} value={retention} onChange={(e) => setRetention(e.target.value)} />
        </Field>
        <Button variant="primary" disabled={save.isPending} onClick={() => save.mutate()}>Save</Button>
      </div>
      <div className="card">
        <div className="card-title">Account</div>
        <div className="row between" style={{ padding: '7px 0' }}><span className="muted">Client</span><strong>{user?.tenantName}</strong></div>
        <div className="row between" style={{ padding: '7px 0' }}><span className="muted">Plan</span><strong>{user?.subscription?.plan === 'never' ? 'Never expires' : user?.subscription?.plan}</strong></div>
        <div className="row between" style={{ padding: '7px 0' }}><span className="muted">Expires</span><strong>{user?.subscription?.expiresAt ? new Date(user.subscription.expiresAt).toDateString() : '—'}</strong></div>
        <div className="divider" />
        <div className="card-title">Policies</div>
        <p className="muted small">Terms of Service · Privacy Policy · Data Processing Terms · Integration Authorization Agreement · Acceptable Use Policy · Affiliate Terms. Grievance contact: privacy@onlinebano.com</p>
      </div>
    </div>
  );
}
