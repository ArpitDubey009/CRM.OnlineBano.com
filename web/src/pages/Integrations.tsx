import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import type { IntegrationDTO, IntegrationProvider } from '@obcrm/shared';
import { api, fmtDateTime, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Button, Field, Modal, Empty, Spinner, ErrorState, useToast } from '../components/ui';
import WarningAmberRounded from '@mui/icons-material/WarningAmberRounded';

interface ProviderInfo { label: string; description: string; permissions: string[]; fields: { key: string; label: string; secret?: boolean; placeholder?: string }[] }
interface IntegrationsResponse { items: IntegrationDTO[]; providers: Record<IntegrationProvider, ProviderInfo> }

export default function Integrations() {
  const qc = useQueryClient();
  const toast = useToast();
  const [connecting, setConnecting] = useState<IntegrationProvider | null>(null);
  const [snippetFor, setSnippetFor] = useState<string | null>(null);
  const { data, isLoading, isError, error, refetch } = useQuery({ queryKey: ['integrations'], queryFn: () => api<IntegrationsResponse>('/integrations'), refetchInterval: 30_000 });

  const disconnect = useMutation({
    mutationFn: (p: IntegrationProvider) => api(`/integrations/${p}/disconnect`, { method: 'POST', body: {} }),
    onSuccess: () => { toast.push('Disconnected — syncing stopped, historical leads kept', 'success'); void qc.invalidateQueries({ queryKey: ['integrations'] }); },
    onError: (e) => toast.push(e instanceof ApiError ? e.message : 'Failed', 'error'),
  });

  if (isLoading) return <div className="card"><Spinner /></div>;
  if (isError || !data) return <div className="card"><ErrorState message={error instanceof ApiError ? error.message : undefined} onRetry={() => void refetch()} /></div>;

  return (
    <div>
      <div className="alert info">Connecting a source requires your authorization. We record who consented, when, and which permissions were granted. You can disconnect at any time.</div>
      <div className="grid cols-2">
        {data.items.map((i) => {
          const info = data.providers[i.provider];
          return (
            <div className="card" key={i.provider}>
              <div className="row between" style={{ marginBottom: 8 }}>
                <strong style={{ fontSize: 14.5 }}>{info.label}</strong>
                <span className={`badge ${i.status === 'connected' ? 'ok' : i.status === 'error' ? 'danger' : 'neutral'}`}>{i.status}</span>
              </div>
              <p className="muted small" style={{ marginTop: 0 }}>{info.description}</p>
              {i.status !== 'disconnected' && (
                <div className="small muted" style={{ marginBottom: 10 }}>
                  {i.authorizedBy && <>Authorized by <strong>{i.authorizedBy}</strong> · </>}
                  Last sync: {i.lastSyncAt ? fmtDateTime(i.lastSyncAt) : 'pending'}
                  {i.lastError && <div className="alert danger" style={{ marginTop: 8, marginBottom: 0 }}><WarningAmberRounded sx={{ fontSize: 16, verticalAlign: '-3px', mr: 0.5 }} />{i.lastError}</div>}
                </div>
              )}
              <div className="row" style={{ gap: 8 }}>
                {i.status === 'disconnected' ? (
                  <Button variant="primary" size="sm" onClick={() => setConnecting(i.provider)}>Connect</Button>
                ) : (
                  <>
                    {i.provider === 'website' && i.config.captureKey && (
                      <Button variant="ghost" size="sm" onClick={() => setSnippetFor(i.config.captureKey!)}>Get snippet</Button>
                    )}
                    {i.status === 'connected' && i.provider !== 'website' && (
                      <Button variant="ghost" size="sm" onClick={() => setConnecting(i.provider)}>Update credentials</Button>
                    )}
                    <Button variant="danger" size="sm" disabled={disconnect.isPending} onClick={() => { if (confirm(`Disconnect ${info.label}? Syncing stops immediately.`)) disconnect.mutate(i.provider); }}>Disconnect</Button>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {connecting && <ConnectModal provider={connecting} info={data.providers[connecting]} onClose={() => setConnecting(null)} onConnected={(key) => { if (key) setSnippetFor(key); }} />}
      {snippetFor && <SnippetModal captureKey={snippetFor} onClose={() => setSnippetFor(null)} />}
    </div>
  );
}

function ConnectModal({ provider, info, onClose, onConnected }: { provider: IntegrationProvider; info: ProviderInfo; onClose: () => void; onConnected: (captureKey?: string) => void }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const [config, setConfig] = useState<Record<string, string>>({});
  const [consent, setConsent] = useState(false);
  const [authorizedBy, setAuthorizedBy] = useState(user?.name ?? '');
  const [error, setError] = useState('');
  const connect = useMutation({
    mutationFn: () => api<{ ok: boolean; captureKey?: string }>('/integrations/connect', { method: 'POST', body: { provider, consent: true, authorizedBy, config } }),
    onSuccess: (r) => {
      toast.push(`${info.label} connected`, 'success');
      void qc.invalidateQueries({ queryKey: ['integrations'] });
      onClose();
      if (r.captureKey) onConnected(r.captureKey);
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : 'Failed'),
  });
  return (
    <Modal title={`Connect ${info.label}`} onClose={onClose} wide>
      <p className="muted small">{info.description}</p>
      <div className="card" style={{ padding: '11px 14px', marginBottom: 14, background: 'var(--surface-2)' }}>
        <strong className="small">Permissions requested:</strong>
        <ul className="small muted" style={{ margin: '6px 0 0', paddingLeft: 18 }}>{info.permissions.map((p) => <li key={p}>{p}</li>)}</ul>
      </div>
      {info.fields.map((f) => (
        <Field key={f.key} label={f.label}>
          {f.secret && f.key === 'serviceAccountJson'
            ? <textarea className="input" placeholder={f.placeholder} value={config[f.key] ?? ''} onChange={(e) => setConfig({ ...config, [f.key]: e.target.value })} />
            : <input className="input" type={f.secret ? 'password' : 'text'} placeholder={f.placeholder} value={config[f.key] ?? ''} onChange={(e) => setConfig({ ...config, [f.key]: e.target.value })} />}
        </Field>
      ))}
      <Field label="Authorized by (full name)">
        <input className="input" value={authorizedBy} onChange={(e) => setAuthorizedBy(e.target.value)} />
      </Field>
      <label className="checkbox-row">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
        <span>I confirm I own or am authorized to connect this account, and I agree to the <strong>Integration Authorization Agreement</strong> and <strong>Acceptable Use Policy</strong>. Consent is recorded with my name, timestamp and IP.</span>
      </label>
      {error && <div className="alert danger" style={{ marginTop: 12 }}>{error}</div>}
      <div className="modal-actions">
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant="primary" disabled={!consent || authorizedBy.trim().length < 2 || connect.isPending} onClick={() => connect.mutate()}>Authorize &amp; connect</Button>
      </div>
    </Modal>
  );
}

function SnippetModal({ captureKey, onClose }: { captureKey: string; onClose: () => void }) {
  const toast = useToast();
  const endpoint = `${window.location.origin}/api/v1/public/capture/${captureKey}`;
  const jsSnippet = `<!-- OnlineBanoCRM lead capture -->
<script>
function obcrmSubmit(form) {
  fetch("${endpoint}", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: form.name.value, phone: form.phone.value,
      email: form.email.value, message: form.message.value,
      website_hp: "" // honeypot: keep empty
    })
  }).then(r => r.json()).then(d => alert(d.ok ? "Thank you!" : "Error"));
  return false;
}
</script>`;
  const wpShortcode = `[obcrm_leads key="${captureKey}" endpoint="${window.location.origin}"]`;
  const copy = (text: string) => { void navigator.clipboard.writeText(text).then(() => toast.push('Copied to clipboard', 'success')); };
  return (
    <Modal title="Website capture — install" onClose={onClose} wide>
      <Field label="Capture endpoint (POST JSON)">
        <div className="row"><code className="mono" style={{ flex: 1, wordBreak: 'break-all' }}>{endpoint}</code><Button size="sm" variant="ghost" onClick={() => copy(endpoint)}>Copy</Button></div>
      </Field>
      <Field label="JavaScript snippet" hint="Fields: name (required), phone or email (one required), message. Honeypot website_hp must stay empty. Rate limit: 30/min per IP.">
        <div className="code-block">{jsSnippet}</div>
        <Button size="sm" variant="ghost" style={{ marginTop: 6 }} onClick={() => copy(jsSnippet)}>Copy snippet</Button>
      </Field>
      <Field label="WordPress shortcode (with the OnlineBano Leads plugin)">
        <div className="code-block">{wpShortcode}</div>
        <Button size="sm" variant="ghost" style={{ marginTop: 6 }} onClick={() => copy(wpShortcode)}>Copy shortcode</Button>
      </Field>
      <Field label="Test with curl">
        <div className="code-block">{`curl -X POST '${endpoint}' \\
  -H 'Content-Type: application/json' \\
  -d '{"name":"Test Lead","phone":"9876543210","message":"From website"}'`}</div>
      </Field>
    </Modal>
  );
}
