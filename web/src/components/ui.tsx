import { createContext, useContext, useState, useCallback, type ReactNode, type ButtonHTMLAttributes } from 'react';
import MuiButton from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import MuiChip from '@mui/material/Chip';
import Snackbar from '@mui/material/Snackbar';
import Alert from '@mui/material/Alert';
import CircularProgress from '@mui/material/CircularProgress';
import MuiSkeleton from '@mui/material/Skeleton';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import CloseRounded from '@mui/icons-material/CloseRounded';
import InboxRounded from '@mui/icons-material/InboxRounded';
import ErrorOutlineRounded from '@mui/icons-material/ErrorOutlineRounded';
import RefreshRounded from '@mui/icons-material/RefreshRounded';
import { gsap } from 'gsap';
import { useTheme } from '@mui/material/styles';
import { useEffect, useRef } from 'react';
import BlobButton from './BlobButton';

// ---------- Toasts (MUI Snackbar + Alert, GSAP slide) ----------
interface Toast { id: number; text: string; kind: 'info' | 'success' | 'error' }
const ToastCtx = createContext<{ push: (text: string, kind?: Toast['kind']) => void }>({ push: () => undefined });
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((text: string, kind: Toast['kind'] = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-3), { id, text, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200);
  }, []);
  return (
    <ToastCtx.Provider value={{ push }}>
      {children}
      {toasts.map((t, i) => (
        <Snackbar key={t.id} open anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} sx={{ bottom: { xs: 16 + i * 60, sm: 24 + i * 60 } }}>
          <Alert severity={t.kind === 'error' ? 'error' : t.kind === 'success' ? 'success' : 'info'} variant="standard" onClose={() => setToasts((x) => x.filter((y) => y.id !== t.id))} sx={{ width: '100%', boxShadow: '0 8px 32px rgba(0,0,0,0.5)' }}>
            {t.text}
          </Alert>
        </Snackbar>
      ))}
    </ToastCtx.Provider>
  );
}

// ---------- Buttons (MUI) ----------
export function Button({ variant = 'default', size, className = '', children, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'default' | 'primary' | 'danger' | 'ghost'; size?: 'sm' | 'icon' }) {
  if (size === 'icon') {
    return <IconButton className={className} size="small" {...(props as Record<string, unknown>)}>{children}</IconButton>;
  }
  // Primary CTAs use the gooey blob button (neon fill on hover)
  if (variant === 'primary') {
    const fullWidth = props.style?.width === '100%';
    return (
      <BlobButton size={size === 'sm' ? 'sm' : 'md'} fullWidth={fullWidth} className={className} {...props}>
        {children}
      </BlobButton>
    );
  }
  const muiVariant = variant === 'danger' ? 'contained' : variant === 'ghost' ? 'text' : 'outlined';
  const color = variant === 'danger' ? 'error' : 'primary';
  return (
    <MuiButton className={className} variant={muiVariant} color={color} size={size === 'sm' ? 'small' : 'medium'} disableElevation {...(props as Record<string, unknown>)}>
      {children}
    </MuiButton>
  );
}

// ---------- Modal (MUI Dialog + GSAP) ----------
export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (ref.current && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      gsap.fromTo(ref.current, { opacity: 0, scale: 0.96, y: 14 }, { opacity: 1, scale: 1, y: 0, duration: 0.35, ease: 'power3.out' });
    }
  }, []);
  return (
    <Dialog open onClose={onClose} maxWidth={wide ? 'md' : 'sm'} fullWidth PaperProps={{ ref }}>
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', pr: 6 }}>
        {title}
        <IconButton onClick={onClose} size="small" sx={{ position: 'absolute', right: 14, top: 14 }} aria-label="Close"><CloseRounded /></IconButton>
      </DialogTitle>
      <DialogContent dividers sx={{ borderColor: 'rgba(127,255,0,0.12)' }}>{children}</DialogContent>
    </Dialog>
  );
}

// ---------- Field ----------
export function Field({ label, error, hint, children }: { label: string; error?: string; hint?: string; children: ReactNode }) {
  return (
    <Box sx={{ mb: 2 }}>
      <Typography component="label" sx={{ display: 'block', fontSize: 12.5, fontWeight: 600, mb: 0.7, color: error ? 'error.main' : 'text.secondary', letterSpacing: '0.02em' }}>
        {label}
      </Typography>
      {children}
      {error && <Typography sx={{ fontSize: 12, color: 'error.main', mt: 0.5 }}>{error}</Typography>}
      {hint && !error && <Typography sx={{ fontSize: 11.5, color: 'text.disabled', mt: 0.5 }}>{hint}</Typography>}
    </Box>
  );
}

// ---------- Badges (MUI Chip) ----------
const STATUS_META: Record<string, { label: string; color: string; bg: string }> = {
  new: { label: 'New', color: '#7FFF00', bg: 'rgba(127,255,0,0.12)' },
  claimed: { label: 'Claimed', color: '#DFFF00', bg: 'rgba(223,255,0,0.12)' },
  contacted: { label: 'Contacted', color: '#9CCC65', bg: 'rgba(156,204,101,0.12)' },
  converted: { label: 'Converted', color: '#7FFF00', bg: 'rgba(127,255,0,0.18)' },
  not_converted: { label: 'Not Converted', color: '#FF5C5C', bg: 'rgba(255,92,92,0.12)' },
};
const STATUS_LIGHT: Record<string, { color: string; bg: string }> = {
  new: { color: '#1B5E20', bg: 'rgba(27,94,32,0.1)' },
  claimed: { color: '#8D6E00', bg: 'rgba(141,110,0,0.12)' },
  contacted: { color: '#33691E', bg: 'rgba(85,139,47,0.12)' },
  converted: { color: '#1B5E20', bg: 'rgba(27,94,32,0.14)' },
  not_converted: { color: '#C62828', bg: 'rgba(198,40,40,0.1)' },
};
export function StatusBadge({ status }: { status: string }) {
  const isLight = useTheme().palette.mode === 'light';
  const m = STATUS_META[status] ?? { label: status, color: '#9CCC65', bg: 'rgba(156,204,101,0.1)' };
  const c = isLight ? (STATUS_LIGHT[status] ?? { color: '#33691E', bg: 'rgba(85,139,47,0.1)' }) : { color: m.color, bg: m.bg };
  return <MuiChip label={m.label} size="small" sx={{ color: c.color, background: c.bg, border: `1px solid ${c.color}44`, fontWeight: 700, fontSize: 11.5 }} />;
}

export function OnlineDot({ online }: { online: boolean }) {
  const isLight = useTheme().palette.mode === 'light';
  const onColor = isLight ? '#1B5E20' : '#7FFF00';
  const offColor = isLight ? 'rgba(11,31,14,0.25)' : 'rgba(255,255,255,0.2)';
  return (
    <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.8 }}>
      <Box sx={{ width: 9, height: 9, borderRadius: '50%', background: online ? onColor : offColor, boxShadow: online && !isLight ? '0 0 10px rgba(127,255,0,0.8)' : 'none', animation: online ? 'pulse-dot 2s infinite' : 'none' }} />
      <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>{online ? 'Online' : 'Offline'}</Typography>
    </Box>
  );
}

// ---------- Empty / loading ----------
export function Empty({ icon, title, sub }: { icon?: ReactNode; title: string; sub?: string }) {
  return (
    <Box sx={{ textAlign: 'center', py: 6, px: 3 }}>
      <Box sx={{ fontSize: 40, mb: 1.5, opacity: 0.5, color: 'primary.main', display: 'flex', justifyContent: 'center' }}>
        {typeof icon === 'string' ? <span>{icon}</span> : (icon ?? <InboxRounded sx={{ fontSize: 44 }} />)}
      </Box>
      <Typography sx={{ fontWeight: 700, fontSize: 15 }}>{title}</Typography>
      {sub && <Typography sx={{ fontSize: 13, color: 'text.secondary', mt: 0.6 }}>{sub}</Typography>}
    </Box>
  );
}
export function ErrorState({ message, onRetry }: { message?: string; onRetry?: () => void }) {
  return (
    <Box sx={{ textAlign: 'center', py: 6, px: 3 }}>
      <ErrorOutlineRounded sx={{ fontSize: 44, mb: 1.5, opacity: 0.7, color: 'error.main' }} />
      <Typography sx={{ fontWeight: 700, fontSize: 15 }}>Couldn't load this page</Typography>
      <Typography sx={{ fontSize: 13, color: 'text.secondary', mt: 0.6, mb: onRetry ? 2 : 0 }}>{message ?? 'Something went wrong while loading. Please try again.'}</Typography>
      {onRetry && <Button variant="primary" size="sm" onClick={onRetry}><RefreshRounded sx={{ fontSize: 16, mr: 0.5 }} /> Retry</Button>}
    </Box>
  );
}
export function Spinner() {
  return <Box sx={{ display: 'flex', justifyContent: 'center', py: 5 }}><CircularProgress size={30} thickness={4} /></Box>;
}
export function Skeleton({ rows = 4 }: { rows?: number }) {
  return <Box sx={{ py: 1 }}>{Array.from({ length: rows }).map((_, i) => <MuiSkeleton key={i} variant="rounded" height={26} sx={{ mb: 1.2, width: `${92 - i * 8}%` }} />)}</Box>;
}

// ---------- Platform icon (Font Awesome brands + MUI) ----------
const FA_BRAND: Record<string, string> = {
  facebook: 'fa-brands fa-facebook-f', instagram: 'fa-brands fa-instagram', whatsapp: 'fa-brands fa-whatsapp',
  linkedin: 'fa-brands fa-linkedin-in', google_sheet: 'fa-brands fa-google', email: 'fa-solid fa-envelope',
  call: 'fa-solid fa-phone', website: 'fa-solid fa-globe', manual: 'fa-solid fa-pen-nib', csv: 'fa-solid fa-file-csv',
  indiamart: 'fa-solid fa-store', workindia: 'fa-solid fa-briefcase',
};
const PLATFORM_COLOR: Record<string, string> = {
  website: '#7FFF00', facebook: '#1877F2', instagram: '#E1306C', whatsapp: '#25D366',
  linkedin: '#0A66C2', indiamart: '#FF5C5C', workindia: '#FFB300', email: '#9CCC65',
  google_sheet: '#DFFF00', call: '#7FFF00', manual: '#9CCC65', csv: '#B0BEC5',
};
const PLATFORM_LIGHT: Record<string, string> = {
  website: '#1B5E20', google_sheet: '#8D6E00', call: '#1B5E20', manual: '#33691E', email: '#33691E',
  indiamart: '#C62828', workindia: '#B26A00', csv: '#546E7A', whatsapp: '#128C4A',
};
export function PlatformIcon({ platform }: { platform: string }) {
  const isLight = useTheme().palette.mode === 'light';
  const cls = FA_BRAND[platform] ?? 'fa-solid fa-circle-nodes';
  const color = isLight ? (PLATFORM_LIGHT[platform] ?? '#33691E') : (PLATFORM_COLOR[platform] ?? '#9CCC65');
  return (
    <Box sx={{ width: 30, height: 30, borderRadius: '9px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: `${color}1A`, color, border: `1px solid ${color}33`, fontSize: 13, flexShrink: 0 }}>
      <i className={cls} />
    </Box>
  );
}

// ---------- Confirm ----------
export function Confirm({ title, message, onConfirm, onClose, danger }: { title: string; message: string; onConfirm: () => void; onClose: () => void; danger?: boolean }) {
  return (
    <Modal title={title} onClose={onClose}>
      <Typography sx={{ color: 'text.secondary', mb: 3 }}>{message}</Typography>
      <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 1 }}>
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant={danger ? 'danger' : 'primary'} onClick={() => { onConfirm(); onClose(); }}>Confirm</Button>
      </Box>
    </Modal>
  );
}
