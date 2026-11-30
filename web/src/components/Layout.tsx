import { useState, useEffect, useRef, type ReactNode, type ComponentType } from 'react';
import { NavLink, useNavigate, useLocation } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import AppBar from '@mui/material/AppBar';
import Toolbar from '@mui/material/Toolbar';
import MuiDrawer from '@mui/material/Drawer';
import Box from '@mui/material/Box';
import List from '@mui/material/List';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemIcon from '@mui/material/ListItemIcon';
import ListItemText from '@mui/material/ListItemText';
import IconButton from '@mui/material/IconButton';
import Badge from '@mui/material/Badge';
import Popover from '@mui/material/Popover';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Avatar from '@mui/material/Avatar';
import Typography from '@mui/material/Typography';
import Alert from '@mui/material/Alert';
import Divider from '@mui/material/Divider';
import Tooltip from '@mui/material/Tooltip';
import Chip from '@mui/material/Chip';
import useMediaQuery from '@mui/material/useMediaQuery';
import { useTheme } from '@mui/material/styles';
import DashboardRounded from '@mui/icons-material/DashboardRounded';
import GroupsRounded from '@mui/icons-material/GroupsRounded';
import BadgeRounded from '@mui/icons-material/BadgeRounded';
import HubRounded from '@mui/icons-material/HubRounded';
import UploadFileRounded from '@mui/icons-material/UploadFileRounded';
import HandshakeRounded from '@mui/icons-material/HandshakeRounded';
import SettingsRounded from '@mui/icons-material/SettingsRounded';
import SpaceDashboardRounded from '@mui/icons-material/SpaceDashboardRounded';
import ApartmentRounded from '@mui/icons-material/ApartmentRounded';
import MonitorHeartRounded from '@mui/icons-material/MonitorHeartRounded';
import ShieldRounded from '@mui/icons-material/ShieldRounded';
import NotificationsRounded from '@mui/icons-material/NotificationsRounded';
import LightModeRounded from '@mui/icons-material/LightModeRounded';
import DarkModeRounded from '@mui/icons-material/DarkModeRounded';
import LogoutRounded from '@mui/icons-material/LogoutRounded';
import MenuRounded from '@mui/icons-material/MenuRounded';
import StarRounded from '@mui/icons-material/StarRounded';
import BoltRounded from '@mui/icons-material/BoltRounded';
import { gsap } from 'gsap';
import { useAuth } from '../lib/auth';
import { api, timeAgo } from '../lib/api';
import type { NotificationDTO } from '@obcrm/shared';
import { usePageTransition } from '../motion';

const DRAWER_W = 264;

interface NavItem { to: string; label: string; icon: ComponentType }
const NAV: Record<string, NavItem[]> = {
  superadmin: [
    { to: '/superadmin', label: 'Overview', icon: SpaceDashboardRounded },
    { to: '/superadmin/clients', label: 'Clients', icon: ApartmentRounded },
    { to: '/superadmin/affiliates', label: 'Affiliates', icon: HandshakeRounded },
    { to: '/superadmin/integrations', label: 'Integration Health', icon: MonitorHeartRounded },
    { to: '/superadmin/audit', label: 'Audit Log', icon: ShieldRounded },
  ],
  admin: [
    { to: '/app', label: 'Dashboard', icon: DashboardRounded },
    { to: '/app/leads', label: 'Leads', icon: GroupsRounded },
    { to: '/app/employees', label: 'Employees', icon: BadgeRounded },
    { to: '/app/integrations', label: 'Integrations', icon: HubRounded },
    { to: '/app/import', label: 'CSV Import', icon: UploadFileRounded },
    { to: '/app/affiliate', label: 'Affiliate Program', icon: HandshakeRounded },
    { to: '/app/settings', label: 'Settings', icon: SettingsRounded },
  ],
  employee: [
    { to: '/app/leads', label: 'Leads', icon: GroupsRounded },
    { to: '/app/my', label: 'My Leads', icon: StarRounded },
  ],
};

function NotificationBell() {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: ['notifications'],
    queryFn: () => api<{ items: NotificationDTO[]; unread: number }>('/notifications'),
    refetchInterval: 25_000,
  });
  const markRead = async () => {
    await api('/notifications/read', { method: 'POST', body: {} }).catch(() => undefined);
    void qc.invalidateQueries({ queryKey: ['notifications'] });
  };
  return (
    <>
      <Tooltip title="Notifications">
        <IconButton onClick={(e) => { setAnchor(e.currentTarget); if (!anchor && data?.unread) void markRead(); }} aria-label="Notifications" sx={{ color: 'text.secondary' }}>
          <Badge badgeContent={data?.unread ?? 0} max={9} color="secondary"><NotificationsRounded /></Badge>
        </IconButton>
      </Tooltip>
      <Popover open={!!anchor} anchorEl={anchor} onClose={() => setAnchor(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }} slotProps={{ paper: { sx: { width: 340, maxHeight: 420 } } }}>
        <Box sx={{ p: 1.6, borderBottom: '1px solid rgba(127,255,0,0.12)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <Typography sx={{ fontWeight: 700, fontSize: 14 }}>Notifications</Typography>
          <Chip label={`${data?.unread ?? 0} new`} size="small" sx={{ height: 20, fontSize: 11 }} color="primary" variant="outlined" />
        </Box>
        <Box sx={{ overflow: 'auto', maxHeight: 350 }}>
          {!data?.items.length && <Typography sx={{ p: 3, textAlign: 'center', color: 'text.secondary', fontSize: 13 }}>No notifications yet</Typography>}
          {data?.items.map((n) => (
            <Box key={n.id} sx={{ px: 2, py: 1.4, borderBottom: '1px solid rgba(127,255,0,0.07)', background: n.readAt ? 'transparent' : 'rgba(127,255,0,0.05)', borderLeft: n.readAt ? 'none' : '3px solid #7FFF00' }}>
              <Typography sx={{ fontSize: 13, fontWeight: 600 }}>{n.title}</Typography>
              {n.body && <Typography sx={{ fontSize: 12, color: 'text.secondary', mt: 0.3 }}>{n.body}</Typography>}
              <Typography sx={{ fontSize: 11, color: 'text.disabled', mt: 0.4 }}>{timeAgo(n.createdAt)}</Typography>
            </Box>
          ))}
        </Box>
      </Popover>
    </>
  );
}

function Brand() {
  const isLight = useTheme().palette.mode === 'light';
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.4, px: 2.4, py: 2.4 }}>
      <Box component="img" src="/logo.png" alt="OnlineBano" sx={{ width: 42, height: 42, borderRadius: '50%', objectFit: 'contain', flexShrink: 0, boxShadow: isLight ? '0 4px 14px rgba(27,94,32,0.25)' : '0 0 24px rgba(223,255,0,0.35)' }} />
      <Box>
        <Typography sx={{ fontWeight: 800, fontSize: 16.5, letterSpacing: '-0.02em', lineHeight: 1.1, background: isLight ? 'linear-gradient(90deg,#0B1F0E,#1B5E20)' : 'linear-gradient(90deg,#FFFFFF,#7FFF00)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>OnlineBanoCRM</Typography>
        <Typography sx={{ fontSize: 10.5, color: 'text.secondary', letterSpacing: '0.14em', textTransform: 'uppercase', mt: 0.2 }}>Leads · Neon Edition</Typography>
      </Box>
    </Box>
  );
}

export function Layout({ title, children }: { title: string; children: ReactNode }) {
  const { user, logout, setTheme } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const muiTheme = useTheme();
  const isLight = muiTheme.palette.mode === 'light';
  const isMobile = useMediaQuery(muiTheme.breakpoints.down('md'));
  const [mobileOpen, setMobileOpen] = useState(false);
  const [userAnchor, setUserAnchor] = useState<HTMLElement | null>(null);
  const navRef = useRef<HTMLDivElement>(null);
  const pageRef = usePageTransition(location.pathname);

  useEffect(() => {
    if (navRef.current && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      gsap.fromTo(navRef.current.querySelectorAll('.nav-item'), { opacity: 0, x: -16 }, { opacity: 1, x: 0, duration: 0.45, stagger: 0.05, ease: 'power2.out', delay: 0.1 });
    }
  }, [user?.role]);

  useEffect(() => { setMobileOpen(false); }, [location.pathname]);

  if (!user) return null;
  const items = NAV[user.role] ?? [];
  const sub = user.subscription;
  const roleLabel = user.role === 'superadmin' ? 'SuperAdmin' : user.role === 'admin' ? 'Admin' : 'Employee';

  const drawer = (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <Brand />
      <Divider />
      <Box ref={navRef} sx={{ flex: 1, overflow: 'auto', py: 1.4 }}>
        <Typography sx={{ px: 3, pb: 0.8, fontSize: 10.5, letterSpacing: '0.16em', textTransform: 'uppercase', color: 'text.secondary', fontWeight: 700 }}>Menu</Typography>
        <List dense disablePadding>
          {items.map((i) => (
            <NavLink key={i.to} to={i.to} end={i.to === '/app' || i.to === '/superadmin'} style={{ textDecoration: 'none', color: 'inherit' }}>
              {({ isActive }) => (
                <ListItemButton selected={isActive} className="nav-item" sx={{ color: isActive ? 'primary.main' : 'text.secondary' }}>
                  <ListItemIcon><i.icon /></ListItemIcon>
                  <ListItemText primary={i.label} />
                  {isActive && <Box sx={{ width: 6, height: 6, borderRadius: '50%', background: isLight ? '#1B5E20' : '#7FFF00', boxShadow: isLight ? 'none' : '0 0 10px #7FFF00' }} />}
                </ListItemButton>
              )}
            </NavLink>
          ))}
        </List>
      </Box>
      <Divider />
      <Box sx={{ p: 2.2 }}>
        {user.tenantName && <Typography sx={{ fontWeight: 700, fontSize: 13.5, mb: 0.6 }}>{user.tenantName}</Typography>}
        {sub && (
          <Chip size="small" icon={<BoltRounded sx={{ fontSize: 14 }} />} label={sub.plan === 'never' ? 'Never expires' : sub.expiresAt ? `${sub.daysLeft}d left · ${sub.plan}` : sub.plan}
            sx={{ fontSize: 11, height: 24, background: isLight ? 'rgba(27,94,32,0.08)' : 'rgba(127,255,0,0.1)', color: 'primary.main', border: isLight ? '1px solid rgba(27,94,32,0.25)' : '1px solid rgba(127,255,0,0.25)' }} />
        )}
        <Typography sx={{ fontSize: 12, color: 'text.secondary', mt: 1 }}>{user.name} · {roleLabel}</Typography>
      </Box>
    </Box>
  );

  return (
    <Box sx={{ display: 'flex', minHeight: '100vh', position: 'relative' }}>
      {/* WebGL ambient layer — full neon in dark, subtle professional green in light */}
      <Box className="webgl-shell" sx={{ position: 'fixed', inset: 0, zIndex: 0, pointerEvents: 'none' }}>
        <WebGLLazy light={isLight} />
      </Box>

      {/* Sidebar */}
      {isMobile ? (
        <MuiDrawer variant="temporary" open={mobileOpen} onClose={() => setMobileOpen(false)} ModalProps={{ keepMounted: true }} sx={{ '& .MuiDrawer-paper': { width: DRAWER_W } }}>{drawer}</MuiDrawer>
      ) : (
        <MuiDrawer variant="permanent" sx={{ width: DRAWER_W, flexShrink: 0, '& .MuiDrawer-paper': { width: DRAWER_W, boxSizing: 'border-box' } }}>{drawer}</MuiDrawer>
      )}

      {/* Main */}
      <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, position: 'relative', zIndex: 1 }}>
        <AppBar position="sticky" elevation={0}>
          <Toolbar sx={{ gap: 1 }}>
            {isMobile && <IconButton onClick={() => setMobileOpen(true)} sx={{ color: 'text.secondary' }}><MenuRounded /></IconButton>}
            <Typography variant="h6" sx={{ flex: 1, fontWeight: 800, letterSpacing: '-0.01em', fontSize: { xs: 17, sm: 20 } }}>{title}</Typography>
            <Tooltip title={user.theme === 'dark' ? 'Switch to light' : 'Switch to dark'}>
              <IconButton onClick={() => setTheme(user.theme === 'dark' ? 'light' : 'dark')} sx={{ color: 'text.secondary' }}>
                {user.theme === 'dark' ? <LightModeRounded /> : <DarkModeRounded />}
              </IconButton>
            </Tooltip>
            <NotificationBell />
            <Tooltip title="Account">
              <IconButton onClick={(e) => setUserAnchor(e.currentTarget)} sx={{ p: 0.4 }}>
                <Avatar sx={{ width: 34, height: 34, fontSize: 14 }}>{user.name?.charAt(0).toUpperCase()}</Avatar>
              </IconButton>
            </Tooltip>
            <Menu anchorEl={userAnchor} open={!!userAnchor} onClose={() => setUserAnchor(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}>
              <Box sx={{ px: 2, py: 1 }}>
                <Typography sx={{ fontWeight: 700, fontSize: 14 }}>{user.name}</Typography>
                <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>@{user.username} · {roleLabel}</Typography>
              </Box>
              <Divider />
              <MenuItem onClick={() => { setUserAnchor(null); void logout().then(() => navigate('/login')); }}>
                <ListItemIcon><LogoutRounded fontSize="small" /></ListItemIcon> Sign out
              </MenuItem>
            </Menu>
          </Toolbar>
        </AppBar>

        <Box component="main" ref={pageRef} sx={{ flex: 1, p: { xs: 2, sm: 3 }, maxWidth: 1460, width: '100%', mx: 'auto' }}>
          {sub?.expired && <Alert severity="error" sx={{ mb: 2 }}>Your subscription has expired. Contact OnlineBano to renew — access is blocked until renewal.</Alert>}
          {sub && !sub.expired && sub.daysLeft != null && sub.daysLeft <= 3 && (
            <Alert severity="warning" sx={{ mb: 2 }}>Subscription expires in {sub.daysLeft} day{sub.daysLeft === 1 ? '' : 's'}. Contact OnlineBano to renew.</Alert>
          )}
          {children}
        </Box>
      </Box>
    </Box>
  );
}

import { lazy, Suspense } from 'react';
const WebGLBackground = lazy(() => import('./WebGLBackground'));
function WebGLLazy({ light = false }: { light?: boolean }) {
  return <Suspense fallback={null}><WebGLBackground intensity={light ? 0.4 : 0.5} light={light} /></Suspense>;
}
