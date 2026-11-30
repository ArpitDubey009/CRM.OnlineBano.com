import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api, fmtDate, ApiError } from '../lib/api';
import { Button, Field, Empty, useToast } from '../components/ui';
import HandshakeRounded from '@mui/icons-material/HandshakeRounded';
import CheckRounded from '@mui/icons-material/CheckRounded';

interface AffiliateRow { id: string; contactName: string; email: string; status: string; createdAt: string }

export default function Affiliate() {
  const qc = useQueryClient();
  const toast = useToast();
  const [form, setForm] = useState({ contactName: '', email: '', phone: '', company: '', notes: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { data } = useQuery({ queryKey: ['my-affiliates'], queryFn: () => api<{ items: AffiliateRow[] }>('/affiliates') });
  const apply = useMutation({
    mutationFn: () => api('/affiliates', { method: 'POST', body: form }),
    onSuccess: () => {
      toast.push('Application submitted — OnlineBano will review it', 'success');
      setForm({ contactName: '', email: '', phone: '', company: '', notes: '' });
      void qc.invalidateQueries({ queryKey: ['my-affiliates'] });
    },
    onError: (e) => { if (e instanceof ApiError) setErrors(e.fields ?? {}); },
  });
  return (
    <div className="grid cols-2">
      <div className="card">
        <div className="card-title"><HandshakeRounded sx={{ fontSize: 19, color: 'primary.main' }} /> OnlineBano Affiliate Program</div>
        <p className="muted small">Refer businesses to OnlineBanoCRM and earn rewards. Submit the form — once OnlineBano approves, your affiliate status is marked Approved. Learn more at <a href="https://onlinebano.com" target="_blank" rel="noreferrer">OnlineBano.com</a>.</p>
        <Field label="Contact name" error={errors.contactName}><input className="input" value={form.contactName} onChange={(e) => setForm({ ...form, contactName: e.target.value })} /></Field>
        <Field label="Email" error={errors.email}><input className="input" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
        <Field label="Phone" error={errors.phone}><input className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
        <Field label="Company (optional)"><input className="input" value={form.company} onChange={(e) => setForm({ ...form, company: e.target.value })} /></Field>
        <Field label="Notes (optional)"><textarea className="input" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
        <Button variant="primary" disabled={apply.isPending} onClick={() => apply.mutate()}>Submit application</Button>
      </div>
      <div className="card">
        <div className="card-title">Your applications</div>
        {!data?.items.length ? <Empty icon={<HandshakeRounded sx={{ fontSize: 44 }} />} title="No applications yet" /> : data.items.map((a) => (
          <div key={a.id} className="row between" style={{ padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
            <div><strong>{a.contactName}</strong><div className="muted small">{a.email} · {fmtDate(a.createdAt)}</div></div>
            <span className={`badge ${a.status === 'approved' ? 'ok' : a.status === 'rejected' ? 'danger' : 'warn'}`}>
              {a.status === 'approved' ? <><CheckRounded sx={{ fontSize: 14, verticalAlign: '-2px', mr: 0.3 }} />Approved</> : a.status}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
