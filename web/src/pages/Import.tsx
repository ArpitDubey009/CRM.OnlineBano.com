import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { PLATFORMS, PLATFORM_LABELS, type Platform } from '@obcrm/shared';
import { api, ApiError } from '../lib/api';
import { Button, Field, useToast } from '../components/ui';
import CheckCircleRounded from '@mui/icons-material/CheckCircleRounded';

interface Preview {
  previewToken: string; totalRows: number; validRows: number; duplicates: number;
  errors: { row: number; error: string }[]; columns: string[];
  sample: { name: string; phone: string | null; email: string | null }[]; platform: Platform;
}

export default function Import() {
  const qc = useQueryClient();
  const toast = useToast();
  const [csv, setCsv] = useState('');
  const [fileName, setFileName] = useState('');
  const [platform, setPlatform] = useState<Platform>('csv');
  const [columns, setColumns] = useState<string[]>([]);
  const [mapping, setMapping] = useState({ name: '', phone: '', email: '', message: '' });
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ created: number; duplicates: number; skipped: number } | null>(null);

  const onFile = async (file: File) => {
    if (file.size > 8_000_000) { setError('File too large (max 8 MB)'); return; }
    const text = await file.text();
    setCsv(text); setFileName(file.name); setPreview(null); setResult(null); setError('');
    const header = text.split(/\r?\n/)[0]?.split(',').map((c) => c.trim().replace(/^"|"$/g, '')) ?? [];
    setColumns(header);
    const guess = (names: string[]) => header.find((h) => names.some((n) => h.toLowerCase().includes(n))) ?? '';
    setMapping({ name: guess(['name']), phone: guess(['phone', 'mobile']), email: guess(['email', 'mail']), message: guess(['message', 'note', 'requirement']) });
  };

  const doPreview = useMutation({
    mutationFn: () => api<Preview>('/imports/csv/preview', { method: 'POST', body: { csv, platform, mapping } }),
    onSuccess: (p) => { setPreview(p); setError(''); },
    onError: (e) => setError(e instanceof ApiError ? (Object.values(e.fields ?? {})[0] ?? e.message) : 'Preview failed'),
  });
  const doCommit = useMutation({
    mutationFn: () => api<{ created: number; duplicates: number; skipped: number }>('/imports/csv/commit', { method: 'POST', body: { csv, platform, mapping, previewToken: preview!.previewToken } }),
    onSuccess: (r) => {
      setResult(r); setPreview(null);
      toast.push(`Imported ${r.created} leads (${r.duplicates} duplicates skipped)`, 'success');
      void qc.invalidateQueries({ queryKey: ['leads'] }); void qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : 'Import failed'),
  });

  return (
    <div className="grid cols-2">
      <div className="card">
        <div className="card-title">1 · Upload &amp; map columns</div>
        <p className="muted small">CSV with a header row. Max 5,000 rows / 8 MB. LinkedIn and WorkIndia exports work here. Duplicates (same phone/email) are skipped automatically.</p>
        <Field label="CSV file">
          <input className="input" type="file" accept=".csv,text/csv" onChange={(e) => { const f = e.target.files?.[0]; if (f) void onFile(f); }} />
          {fileName && <div className="hint">Loaded: {fileName}</div>}
        </Field>
        <Field label="Assign to platform">
          <select className="input" value={platform} onChange={(e) => setPlatform(e.target.value as Platform)}>
            {PLATFORMS.map((p) => <option key={p} value={p}>{PLATFORM_LABELS[p]}</option>)}
          </select>
        </Field>
        {columns.length > 0 && (
          <>
            {(['name', 'phone', 'email', 'message'] as const).map((k) => (
              <Field key={k} label={`${k[0].toUpperCase() + k.slice(1)} column${k === 'name' ? ' (required)' : ''}`}>
                <select className="input" value={mapping[k]} onChange={(e) => setMapping({ ...mapping, [k]: e.target.value })}>
                  <option value="">— not mapped —</option>
                  {columns.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </Field>
            ))}
            <Button variant="primary" disabled={!csv || !mapping.name || doPreview.isPending} onClick={() => doPreview.mutate()}>
              {doPreview.isPending ? 'Validating…' : 'Preview import'}
            </Button>
          </>
        )}
        {error && <div className="alert danger" style={{ marginTop: 12 }}>{error}</div>}
      </div>

      <div className="card">
        <div className="card-title">2 · Review &amp; commit</div>
        {result ? (
          <div className="alert ok">
            <CheckCircleRounded sx={{ fontSize: 18, verticalAlign: '-4px', mr: 0.6 }} /> Import complete: <strong>{result.created}</strong> created · <strong>{result.duplicates}</strong> duplicates skipped · <strong>{result.skipped}</strong> invalid rows.
          </div>
        ) : !preview ? (
          <p className="muted small">Upload a file and run the preview. Nothing is imported until you confirm.</p>
        ) : (
          <>
            <div className="grid cols-3" style={{ marginBottom: 14 }}>
              <div className="card stat-card" style={{ padding: 12 }}><div className="label">Rows</div><div className="value" style={{ fontSize: 21 }}>{preview.totalRows}</div></div>
              <div className="card stat-card" style={{ padding: 12 }}><div className="label">Will import</div><div className="value" style={{ fontSize: 21, color: 'var(--ok)' }}>{preview.validRows}</div></div>
              <div className="card stat-card" style={{ padding: 12 }}><div className="label">Duplicates</div><div className="value" style={{ fontSize: 21, color: 'var(--warn)' }}>{preview.duplicates}</div></div>
            </div>
            {preview.errors.length > 0 && (
              <div className="alert warn" style={{ maxHeight: 120, overflowY: 'auto' }}>
                {preview.errors.map((e) => <div key={e.row}>Row {e.row}: {e.error}</div>)}
              </div>
            )}
            {preview.sample.length > 0 && (
              <div className="table-wrap" style={{ marginBottom: 14 }}>
                <table className="tbl">
                  <thead><tr><th>Name</th><th>Phone</th><th>Email</th></tr></thead>
                  <tbody>{preview.sample.map((s, i) => <tr key={i}><td>{s.name}</td><td>{s.phone ?? '—'}</td><td>{s.email ?? '—'}</td></tr>)}</tbody>
                </table>
              </div>
            )}
            <Button variant="primary" disabled={doCommit.isPending || preview.validRows === 0} onClick={() => doCommit.mutate()}>
              {doCommit.isPending ? 'Importing…' : `Import ${preview.validRows} leads`}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
