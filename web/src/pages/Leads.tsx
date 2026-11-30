import { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { PLATFORMS, PLATFORM_LABELS, LEAD_STATUS_LABELS, type LeadDTO, type LeadDetailDTO, type LeadListResponse, type Platform } from '@obcrm/shared';
import { api, fmtDateTime, timeAgo, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Button, Field, Modal, StatusBadge, PlatformIcon, Empty, Spinner, useToast } from '../components/ui';
import CloseRounded from '@mui/icons-material/CloseRounded';
import PersonRounded from '@mui/icons-material/PersonRounded';
import WarningAmberRounded from '@mui/icons-material/WarningAmberRounded';
import BoltRounded from '@mui/icons-material/BoltRounded';
import DeleteOutlineRounded from '@mui/icons-material/DeleteOutlineRounded';
import DownloadRounded from '@mui/icons-material/DownloadRounded';
import AddRounded from '@mui/icons-material/AddRounded';
import FolderOpenRounded from '@mui/icons-material/FolderOpenRounded';
import ArrowForwardRounded from '@mui/icons-material/ArrowForwardRounded';
import UndoRounded from '@mui/icons-material/UndoRounded';

const ACTIVITY_LABELS: Record<string, string> = {
  'lead.created': 'Lead created', 'lead.claimed': 'Claimed', 'lead.remark_added': 'Remark added',
  'lead.status_changed': 'Status changed', 'lead.reassigned': 'Reassigned', 'lead.duplicate_received': 'Duplicate submission received',
  'lead.erased_dpdp': 'Contact data erased (DPDP)',
};

function LeadDrawer({ leadId, onClose }: { leadId: string; onClose: () => void }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const [remark, setRemark] = useState('');
  const { data: lead, isLoading } = useQuery({ queryKey: ['lead', leadId], queryFn: () => api<LeadDetailDTO>(`/leads/${leadId}`) });
  const { data: employees } = useQuery({
    queryKey: ['employees'], queryFn: () => api<{ items: { id: string; name: string }[] }>('/employees'),
    enabled: user?.role === 'admin',
  });

  const invalidate = () => { void qc.invalidateQueries({ queryKey: ['lead', leadId] }); void qc.invalidateQueries({ queryKey: ['leads'] }); void qc.invalidateQueries({ queryKey: ['dashboard'] }); };
  const claim = useMutation({
    mutationFn: () => api(`/leads/${leadId}/claim`, { method: 'POST', body: {} }),
    onSuccess: () => { toast.push('Lead claimed — it is yours now', 'success'); invalidate(); },
    onError: (e) => { toast.push(e instanceof ApiError ? e.message : 'Claim failed', 'error'); invalidate(); },
  });
  const status = useMutation({
    mutationFn: (s: string) => api(`/leads/${leadId}/status`, { method: 'PATCH', body: { status: s } }),
    onSuccess: () => { toast.push('Status updated', 'success'); invalidate(); },
    onError: (e) => toast.push(e instanceof ApiError ? e.message : 'Update failed', 'error'),
  });
  const addRemark = useMutation({
    mutationFn: () => api(`/leads/${leadId}/remarks`, { method: 'POST', body: { body: remark } }),
    onSuccess: () => { setRemark(''); toast.push('Remark added', 'success'); invalidate(); },
    onError: (e) => toast.push(e instanceof ApiError ? e.message : 'Failed', 'error'),
  });
  const reassign = useMutation({
    mutationFn: (ownerId: string | null) => api(`/leads/${leadId}/reassign`, { method: 'POST', body: { ownerId } }),
    onSuccess: () => { toast.push('Lead reassigned', 'success'); invalidate(); },
    onError: (e) => toast.push(e instanceof ApiError ? e.message : 'Failed', 'error'),
  });
  const erase = useMutation({
    mutationFn: () => api(`/leads/${leadId}/erase`, { method: 'POST', body: {} }),
    onSuccess: () => { toast.push('Contact data erased (DPDP)', 'success'); invalidate(); },
    onError: (e) => toast.push(e instanceof ApiError ? e.message : 'Failed', 'error'),
  });

  const isOwner = lead?.ownerId === user?.id;
  const canEdit = user?.role === 'admin' || isOwner;

  return (
    <>
      <div className="drawer-overlay" onClick={onClose} />
      <div className="drawer" role="dialog" aria-label="Lead details">
        <div className="row between" style={{ marginBottom: 14 }}>
          <div className="row"><PlatformIcon platform={lead?.platform ?? 'manual'} /><h3>{lead?.name ?? '…'}</h3></div>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close"><CloseRounded /></Button>
        </div>
        {isLoading || !lead ? <Spinner /> : (
          <>
            <div className="row wrap" style={{ marginBottom: 12 }}>
              <StatusBadge status={lead.status} />
              <span className="badge neutral">{PLATFORM_LABELS[lead.platform]}</span>
              {lead.ownerName ? <span className="badge claimed"><PersonRounded sx={{ fontSize: 14, verticalAlign: '-2px', mr: 0.4 }} />{lead.ownerName}</span> : <span className="badge new">Unclaimed</span>}
              {(lead.duplicateCount ?? 0) > 0 && <span className="badge warn"><WarningAmberRounded sx={{ fontSize: 14, verticalAlign: '-2px', mr: 0.4 }} />{lead.duplicateCount} duplicate hit{lead.duplicateCount === 1 ? '' : 's'}</span>}
            </div>
            <div className="card" style={{ padding: '13px 16px', marginBottom: 14 }}>
              <div className="small muted">Phone</div><div style={{ fontWeight: 600 }}>{lead.phone ?? '—'}</div>
              <div className="small muted" style={{ marginTop: 8 }}>Email</div><div style={{ fontWeight: 600 }}>{lead.email ?? '—'}</div>
              {lead.message && <><div className="small muted" style={{ marginTop: 8 }}>Message</div><div>{lead.message}</div></>}
              <div className="small muted" style={{ marginTop: 8 }}>Received {fmtDateTime(lead.createdAt)}</div>
            </div>

            {!lead.ownerId && (
              <Button variant="primary" style={{ width: '100%', marginBottom: 12 }} disabled={claim.isPending} onClick={() => claim.mutate()}>
                <BoltRounded sx={{ fontSize: 18, mr: 0.5 }} /> Claim this lead
              </Button>
            )}
            {canEdit && lead.ownerId && (
              <Field label="Status">
                <select className="input" value={['contacted', 'converted', 'not_converted'].includes(lead.status) ? lead.status : ''} disabled={status.isPending}
                  onChange={(e) => e.target.value && status.mutate(e.target.value)}>
                  <option value="" disabled>Set outcome…</option>
                  <option value="contacted">Contacted</option>
                  <option value="converted">Converted</option>
                  <option value="not_converted">Not Converted</option>
                </select>
              </Field>
            )}
            {user?.role === 'admin' && (
              <Field label="Owner (admin override)">
                <select className="input" value={lead.ownerId ?? ''} onChange={(e) => reassign.mutate(e.target.value || null)}>
                  <option value="">Unclaimed</option>
                  {employees?.items.map((e2) => <option key={e2.id} value={e2.id}>{e2.name}</option>)}
                </select>
              </Field>
            )}

            <div className="divider" />
            <h4 style={{ marginBottom: 10 }}>Remarks</h4>
            {canEdit && (
              <div style={{ marginBottom: 12 }}>
                <textarea className="input" placeholder={isOwner || user?.role === 'admin' ? 'Add a remark…' : 'Only the owner can add remarks'} value={remark} onChange={(e) => setRemark(e.target.value)} />
                <Button variant="primary" size="sm" style={{ marginTop: 7 }} disabled={!remark.trim() || addRemark.isPending} onClick={() => addRemark.mutate()}>Add remark</Button>
              </div>
            )}
            {!lead.remarks.length && <div className="muted small">No remarks yet.</div>}
            {lead.remarks.map((r) => (
              <div key={r.id} className="remark"><div className="meta">{r.authorName} · {timeAgo(r.createdAt)}</div>{r.body}</div>
            ))}

            <div className="divider" />
            <h4 style={{ marginBottom: 10 }}>Activity timeline</h4>
            <ul className="timeline">
              {lead.activity.map((a) => (
                <li key={a.id}>
                  <div style={{ fontWeight: 600, fontSize: 13 }}>{ACTIVITY_LABELS[a.action] ?? a.action}</div>
                  <div className="small muted">{a.actorName} · {fmtDateTime(a.createdAt)}
                    {a.action === 'lead.status_changed' && a.meta ? ` · ${String((a.meta as Record<string, string>).from)} → ${String((a.meta as Record<string, string>).to)}` : ''}
                  </div>
                </li>
              ))}
            </ul>

            {lead.duplicateHits.length > 0 && (
              <>
                <div className="divider" />
                <h4 style={{ marginBottom: 10 }}>Duplicate submissions</h4>
                {lead.duplicateHits.map((h) => (
                  <div key={h.id} className="small muted" style={{ marginBottom: 5 }}><UndoRounded sx={{ fontSize: 14, verticalAlign: '-2px', mr: 0.4 }} />{h.source} · matched by {h.matchType} · {fmtDateTime(h.createdAt)}</div>
                ))}
              </>
            )}

            {user?.role === 'admin' && (
              <>
                <div className="divider" />
                <Button variant="danger" size="sm" disabled={erase.isPending} onClick={() => { if (confirm('Erase this contact\'s personal data? This cannot be undone (DPDP erasure).')) erase.mutate(); }}>
                  <DeleteOutlineRounded sx={{ fontSize: 16, mr: 0.5 }} /> Erase contact data (DPDP)
                </Button>
              </>
            )}
          </>
        )}
      </div>
    </>
  );
}

function QuickAddModal({ onClose, defaultPlatform }: { onClose: () => void; defaultPlatform: Platform }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [form, setForm] = useState({ platform: defaultPlatform as string, name: '', phone: '', email: '', message: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const add = useMutation({
    mutationFn: () => api('/leads', { method: 'POST', body: form }),
    onSuccess: () => { toast.push('Lead added', 'success'); void qc.invalidateQueries({ queryKey: ['leads'] }); void qc.invalidateQueries({ queryKey: ['dashboard'] }); onClose(); },
    onError: (e) => {
      if (e instanceof ApiError) {
        if (e.code === 'DUPLICATE_LEAD') { toast.push('Duplicate — this phone/email already exists in your leads', 'error'); }
        setErrors(e.fields ?? {});
        if (!e.fields) toast.push(e.message, 'error');
      }
    },
  });
  return (
    <Modal title="Quick add lead" onClose={onClose}>
      <Field label="Source">
        <select className="input" value={form.platform} onChange={(e) => setForm({ ...form, platform: e.target.value })}>
          {PLATFORMS.map((p) => <option key={p} value={p}>{PLATFORM_LABELS[p]}</option>)}
        </select>
      </Field>
      <Field label="Name" error={errors.name}><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
      <Field label="Phone" error={errors.phone} hint="Indian numbers auto-normalize to +91"><input className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="98765 43210" /></Field>
      <Field label="Email" error={errors.email}><input className="input" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
      <Field label="Message / notes"><textarea className="input" value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} /></Field>
      <div className="modal-actions">
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant="primary" disabled={add.isPending || !form.name.trim()} onClick={() => add.mutate()}>Add lead</Button>
      </div>
    </Modal>
  );
}

export default function Leads({ mineOnly }: { mineOnly?: boolean }) {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const platform = (params.get('platform') ?? '') as Platform | '';
  const status = params.get('status') ?? '';
  const q = params.get('q') ?? '';
  const [search, setSearch] = useState(q);
  const [selected, setSelected] = useState<string | null>(null);
  const [quickAdd, setQuickAdd] = useState(false);
  const [cursor, setCursor] = useState<string | null>(null);

  useEffect(() => { setCursor(null); }, [platform, status, q, mineOnly]);
  useEffect(() => { const t = setTimeout(() => { if (search !== q) { const p = new URLSearchParams(params); if (search) p.set('q', search); else p.delete('q'); setParams(p, { replace: true }); } }, 350); return () => clearTimeout(t); }, [search]);

  const query = new URLSearchParams();
  if (platform) query.set('platform', platform);
  if (status) query.set('status', status);
  if (q) query.set('q', q);
  if (mineOnly) query.set('owner', 'me');
  if (cursor) query.set('cursor', cursor);
  query.set('limit', '25');

  const { data, isLoading, isFetching } = useQuery({
    queryKey: ['leads', platform, status, q, mineOnly, cursor],
    queryFn: () => api<LeadListResponse>(`/leads?${query.toString()}`),
    refetchInterval: 30_000,
  });

  const setParam = (k: string, v: string) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v); else p.delete(k);
    setParams(p, { replace: true });
  };

  return (
    <div>
      <div className="row wrap" style={{ marginBottom: 14 }}>
        <input className="input" style={{ maxWidth: 280 }} placeholder="Search name, phone, email…" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select className="input" style={{ maxWidth: 170 }} value={status} onChange={(e) => setParam('status', e.target.value)}>
          <option value="">All statuses</option>
          {Object.entries(LEAD_STATUS_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <div className="spacer" />
        {user?.role === 'admin' && <Button variant="ghost" onClick={() => { window.location.href = '/api/v1/leads/export'; }}><DownloadRounded sx={{ fontSize: 18, mr: 0.5 }} /> Export CSV</Button>}
        <Button variant="primary" onClick={() => setQuickAdd(true)}><AddRounded sx={{ fontSize: 18, mr: 0.5 }} /> Quick add</Button>
      </div>

      {!mineOnly && (
        <div className="tabs">
          <div className={`tab ${!platform ? 'active' : ''}`} onClick={() => setParam('platform', '')}>All platforms</div>
          {PLATFORMS.map((p) => (
            <div key={p} className={`tab ${platform === p ? 'active' : ''}`} onClick={() => setParam('platform', p)}>{PLATFORM_LABELS[p]}</div>
          ))}
        </div>
      )}

      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        {isLoading ? <div style={{ padding: 20 }}><Spinner /></div> : !data?.items.length ? (
          <Empty icon={<FolderOpenRounded sx={{ fontSize: 44 }} />} title="No leads here yet" sub={mineOnly ? 'Claim leads from the platform lists to see them here.' : 'Leads from your connected sources will appear in these lists.'} />
        ) : (
          <div className="table-wrap" style={{ border: 'none', borderRadius: 0 }}>
            <table className="tbl">
              <thead>
                <tr><th>Lead</th><th>Contact</th><th>Platform</th><th>Status</th><th>Owner</th><th>Received</th></tr>
              </thead>
              <tbody>
                {data.items.map((l: LeadDTO) => (
                  <tr key={l.id} className="clickable" onClick={() => setSelected(l.id)}>
                    <td><strong>{l.name}</strong>{l.message && <div className="muted" style={{ maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{l.message}</div>}</td>
                    <td><div>{l.phone ?? '—'}</div><div className="muted">{l.email ?? ''}</div></td>
                    <td><span className="row" style={{ gap: 7 }}><PlatformIcon platform={l.platform} /><span className="small">{PLATFORM_LABELS[l.platform]}</span></span></td>
                    <td><StatusBadge status={l.status} /></td>
                    <td>{l.ownerId === user?.id ? <span className="badge claimed">You</span> : l.ownerName ? <span className="small">{l.ownerName}</span> : <span className="muted small">Unclaimed</span>}</td>
                    <td className="muted small">{timeAgo(l.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && (
          <div className="row between" style={{ padding: '11px 16px', borderTop: '1px solid var(--border)' }}>
            <span className="small muted">{data.total} lead{data.total === 1 ? '' : 's'} {isFetching ? '· refreshing…' : ''}</span>
            {data.nextCursor && <Button variant="ghost" size="sm" onClick={() => setCursor(data.nextCursor)}>Next page <ArrowForwardRounded sx={{ fontSize: 16, ml: 0.3 }} /></Button>}
          </div>
        )}
      </div>

      {selected && <LeadDrawer leadId={selected} onClose={() => setSelected(null)} />}
      {quickAdd && <QuickAddModal onClose={() => setQuickAdd(false)} defaultPlatform={(platform || (mineOnly ? 'call' : 'manual')) as Platform} />}
    </div>
  );
}
