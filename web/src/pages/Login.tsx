import { useState, useEffect, useRef, lazy, Suspense, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import Box from '@mui/material/Box';
import TextField from '@mui/material/TextField';
import InputAdornment from '@mui/material/InputAdornment';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import Alert from '@mui/material/Alert';
import Chip from '@mui/material/Chip';
import Divider from '@mui/material/Divider';
import CircularProgress from '@mui/material/CircularProgress';
import PersonRounded from '@mui/icons-material/PersonRounded';
import LockRounded from '@mui/icons-material/LockRounded';
import VisibilityRounded from '@mui/icons-material/VisibilityRounded';
import VisibilityOffRounded from '@mui/icons-material/VisibilityOffRounded';
import ArrowForwardRounded from '@mui/icons-material/ArrowForwardRounded';
import BoltRounded from '@mui/icons-material/BoltRounded';
import SecurityRounded from '@mui/icons-material/SecurityRounded';
import HubRounded from '@mui/icons-material/HubRounded';
import { gsap } from 'gsap';
import { useTheme } from '@mui/material/styles';
import { useAuth } from '../lib/auth';
import { ApiError } from '../lib/api';
import BlobButton from '../components/BlobButton';

const WebGLBackground = lazy(() => import('../components/WebGLBackground'));

const DEMO = [
  { label: 'SuperAdmin', u: 'superadmin', p: 'SuperAdmin@123', icon: 'fa-solid fa-shield-halved' },
  { label: 'Admin', u: 'admin', p: 'Admin@12345', icon: 'fa-solid fa-building' },
  { label: 'Employee', u: 'priya', p: 'Employee@123', icon: 'fa-solid fa-user' },
];

const FEATURES = [
  { icon: BoltRounded, title: 'First-wins claiming', sub: 'Atomic lead ownership — no double work' },
  { icon: HubRounded, title: '12 lead sources', sub: 'Meta, WhatsApp, IndiaMART, web & more' },
  { icon: SecurityRounded, title: 'DPDP-ready', sub: 'Consent, retention & erasure built in' },
];

export default function Login() {
  const { login, user } = useAuth();
  const isLight = useTheme().palette.mode === 'light';
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (user) navigate(user.role === 'superadmin' ? '/superadmin' : user.role === 'admin' ? '/app' : '/app/leads', { replace: true });
  }, [user, navigate]);

  useEffect(() => {
    if (!rootRef.current || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ defaults: { ease: 'power3.out' } });
      tl.fromTo('.login-logo', { scale: 0, rotate: -120 }, { scale: 1, rotate: 0, duration: 0.8, ease: 'back.out(1.7)' })
        .fromTo('.login-title', { opacity: 0, y: 30 }, { opacity: 1, y: 0, duration: 0.7 }, '-=0.4')
        .fromTo('.login-sub', { opacity: 0, y: 20 }, { opacity: 1, y: 0, duration: 0.6 }, '-=0.45')
        .fromTo('.login-feature', { opacity: 0, x: -24 }, { opacity: 1, x: 0, duration: 0.5, stagger: 0.12 }, '-=0.3')
        .fromTo('.login-card', { opacity: 0, y: 40, scale: 0.97 }, { opacity: 1, y: 0, scale: 1, duration: 0.7 }, '-=0.5')
        .fromTo('.login-demo', { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 0.5 }, '-=0.3');
    }, rootRef);
    return () => ctx.revert();
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      await login(username.trim(), password);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Login failed. Try again.');
      if (rootRef.current && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        gsap.fromTo('.login-card', { x: 0 }, { x: 8, duration: 0.07, repeat: 5, yoyo: true, ease: 'power1.inOut', onComplete: () => gsap.set('.login-card', { x: 0 }) });
      }
    } finally { setBusy(false); }
  };

  return (
    <Box ref={rootRef} sx={{ minHeight: '100vh', position: 'relative', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', p: { xs: 2, md: 4 } }}>
      <Box sx={{ position: 'fixed', inset: 0, zIndex: 0 }}>
        <Suspense fallback={null}><WebGLBackground intensity={isLight ? 0.6 : 1} light={isLight} /></Suspense>
      </Box>
      <Box sx={{ position: 'fixed', inset: 0, zIndex: 0, background: isLight ? 'radial-gradient(900px 500px at 20% 30%, rgba(27,94,32,0.1), transparent 60%), radial-gradient(700px 500px at 85% 75%, rgba(127,255,0,0.12), transparent 55%)' : 'radial-gradient(900px 500px at 20% 30%, rgba(27,94,32,0.28), transparent 60%), radial-gradient(700px 500px at 85% 75%, rgba(127,255,0,0.07), transparent 55%)', pointerEvents: 'none' }} />

      <Box sx={{ position: 'relative', zIndex: 1, display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1.1fr 1fr' }, gap: { xs: 4, md: 8 }, alignItems: 'center', maxWidth: 1100, width: '100%' }}>
        {/* Hero */}
        <Box sx={{ display: { xs: 'none', md: 'block' } }}>
          <Box component="img" src="/logo.png" alt="OnlineBano" className="login-logo" sx={{ width: 76, height: 76, borderRadius: '50%', objectFit: 'contain', boxShadow: isLight ? '0 8px 28px rgba(27,94,32,0.25)' : '0 0 50px rgba(223,255,0,0.4)', mb: 3 }} />
          <Typography className="login-title" variant="h2" sx={{ fontWeight: 900, letterSpacing: '-0.03em', lineHeight: 1.05, mb: 1.5 }}>
            OnlineBano<Box component="span" sx={{ background: isLight ? 'linear-gradient(90deg,#1B5E20,#558B2F)' : 'linear-gradient(90deg,#7FFF00,#DFFF00)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>CRM</Box>
          </Typography>
          <Typography className="login-sub" sx={{ color: 'text.secondary', fontSize: 16, mb: 4, maxWidth: 420 }}>
            The multi-tenant leads CRM. Claim, convert, and grow — across every channel.
          </Typography>
          {FEATURES.map((f) => (
            <Box key={f.title} className="login-feature" sx={{ display: 'flex', gap: 1.6, alignItems: 'flex-start', mb: 2.2 }}>
              <Box sx={{ width: 40, height: 40, borderRadius: '12px', display: 'grid', placeItems: 'center', background: isLight ? 'rgba(27,94,32,0.08)' : 'rgba(127,255,0,0.1)', border: isLight ? '1px solid rgba(27,94,32,0.25)' : '1px solid rgba(127,255,0,0.25)', color: 'primary.main', flexShrink: 0 }}><f.icon /></Box>
              <Box>
                <Typography sx={{ fontWeight: 700, fontSize: 14.5 }}>{f.title}</Typography>
                <Typography sx={{ fontSize: 12.5, color: 'text.secondary' }}>{f.sub}</Typography>
              </Box>
            </Box>
          ))}
        </Box>

        {/* Card */}
        <Box className="login-card" sx={{ background: isLight ? 'rgba(255,255,255,0.96)' : 'rgba(6,11,7,0.78)', backdropFilter: 'blur(24px)', border: isLight ? '1px solid rgba(27,94,32,0.2)' : '1px solid rgba(127,255,0,0.2)', borderRadius: '22px', p: { xs: 3, sm: 4 }, boxShadow: isLight ? '0 24px 70px rgba(11,31,14,0.16)' : '0 0 70px rgba(127,255,0,0.1), 0 30px 90px rgba(0,0,0,0.6)', maxWidth: 440, width: '100%', mx: 'auto' }}>
          <Box sx={{ display: { xs: 'flex', md: 'none' }, alignItems: 'center', gap: 1.4, mb: 2.5 }}>
            <Box component="img" src="/logo.png" alt="OnlineBano" sx={{ width: 44, height: 44, borderRadius: '50%', objectFit: 'contain', flexShrink: 0 }} />
            <Typography sx={{ fontWeight: 800, fontSize: 19 }}>OnlineBanoCRM</Typography>
          </Box>
          <Typography variant="h5" sx={{ fontWeight: 800, mb: 0.5 }}>Welcome back</Typography>
          <Typography sx={{ color: 'text.secondary', fontSize: 13.5, mb: 3 }}>Sign in to your workspace</Typography>

          {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

          <form onSubmit={submit}>
            <TextField fullWidth label="Username" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoFocus required sx={{ mb: 2 }}
              InputProps={{ startAdornment: <InputAdornment position="start"><PersonRounded sx={{ color: 'text.disabled' }} /></InputAdornment> }} />
            <TextField fullWidth label="Password" type={showPw ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required sx={{ mb: 2.5 }}
              InputProps={{
                startAdornment: <InputAdornment position="start"><LockRounded sx={{ color: 'text.disabled' }} /></InputAdornment>,
                endAdornment: <InputAdornment position="end"><IconButton onClick={() => setShowPw(!showPw)} edge="end" size="small">{showPw ? <VisibilityOffRounded /> : <VisibilityRounded />}</IconButton></InputAdornment>,
              }} />
            <BlobButton type="submit" size="lg" fullWidth disabled={busy}>
              {busy ? <CircularProgress size={22} sx={{ color: 'inherit' }} /> : <>Sign in <ArrowForwardRounded sx={{ fontSize: 19 }} /></>}
            </BlobButton>
          </form>

          <Divider sx={{ my: 2.5, fontSize: 11, color: 'text.disabled' }}>DEMO ACCOUNTS</Divider>
          <Box className="login-demo" sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
            {DEMO.map((d) => (
              <Chip key={d.u} icon={<i className={d.icon} style={{ fontSize: 12 }} />} label={`${d.label} · ${d.u} / ${d.p}`} onClick={() => { setUsername(d.u); setPassword(d.p); }}
                variant="outlined" sx={{ justifyContent: 'flex-start', height: 34, fontSize: 12, cursor: 'pointer', borderColor: isLight ? 'rgba(27,94,32,0.3)' : 'rgba(127,255,0,0.25)', '&:hover': { background: isLight ? 'rgba(27,94,32,0.08)' : 'rgba(127,255,0,0.1)', borderColor: isLight ? '#1B5E20' : '#7FFF00' }, '& .MuiChip-label': { fontFamily: '"JetBrains Mono Variable",monospace' } }} />
            ))}
            <Chip icon={<i className="fa-solid fa-clock" style={{ fontSize: 12 }} />} label="Expiring client · admin2 / Admin@12345" onClick={() => { setUsername('admin2'); setPassword('Admin@12345'); }}
              variant="outlined" sx={{ justifyContent: 'flex-start', height: 34, fontSize: 12, cursor: 'pointer', borderColor: isLight ? 'rgba(141,110,0,0.35)' : 'rgba(223,255,0,0.3)', color: isLight ? '#8D6E00' : '#DFFF00', '&:hover': { background: isLight ? 'rgba(141,110,0,0.08)' : 'rgba(223,255,0,0.08)' }, '& .MuiChip-label': { fontFamily: '"JetBrains Mono Variable",monospace' } }} />
          </Box>
          <Typography sx={{ fontSize: 11, color: 'text.disabled', textAlign: 'center', mt: 2.5 }}>
            Forgot password? Contact your administrator.<br />Terms · Privacy · Data Processing · Acceptable Use
          </Typography>
        </Box>
      </Box>
    </Box>
  );
}
