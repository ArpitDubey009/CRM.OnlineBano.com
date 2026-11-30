import { createTheme, ThemeProvider } from '@mui/material/styles';
import CssBaseline from '@mui/material/CssBaseline';
import type { ReactNode } from 'react';
import { useAuth } from './lib/auth';

/* ── OnlineBanoCRM neon palette ────────────────────────────────
   #000000 black · #1B5E20 deep green · #7FFF00 chartreuse
   #DFFF00 lime · #FFFFFF white                                    */
export const C = {
  black: '#000000',
  green: '#1B5E20',
  neon: '#7FFF00',
  lime: '#DFFF00',
  white: '#FFFFFF',
  danger: '#FF5C5C',
  glass: 'rgba(8, 14, 9, 0.72)',
  glassSolid: '#070D08',
  border: 'rgba(127, 255, 0, 0.16)',
  borderStrong: 'rgba(127, 255, 0, 0.42)',
  text2: 'rgba(255,255,255,0.64)',
  text3: 'rgba(255,255,255,0.40)',
};

const fontFamily = '"Space Grotesk Variable", "Space Grotesk", system-ui, -apple-system, sans-serif';
const monoFamily = '"JetBrains Mono Variable", "JetBrains Mono", ui-monospace, monospace';

const shape = { borderRadius: 14 };

const darkComponents = {
  MuiCssBaseline: {
    styleOverrides: {
      body: { backgroundColor: C.black, color: C.white },
      '*::-webkit-scrollbar': { width: 9, height: 9 },
      '*::-webkit-scrollbar-thumb': { background: 'rgba(127,255,0,0.22)', borderRadius: 8, border: '2px solid #000' },
      '*::-webkit-scrollbar-thumb:hover': { background: 'rgba(127,255,0,0.4)' },
      '*::-webkit-scrollbar-track': { background: 'transparent' },
    },
  },
  MuiButton: {
    styleOverrides: {
      root: { textTransform: 'none' as const, fontWeight: 600, borderRadius: 12, fontFamily },
      containedPrimary: {
        color: '#001500',
        background: `linear-gradient(135deg, ${C.neon} 0%, ${C.lime} 100%)`,
        boxShadow: '0 0 22px rgba(127,255,0,0.35), 0 4px 14px rgba(0,0,0,0.4)',
        '&:hover': { boxShadow: '0 0 32px rgba(127,255,0,0.55), 0 6px 18px rgba(0,0,0,0.5)', background: `linear-gradient(135deg, ${C.lime} 0%, ${C.neon} 100%)` },
        '&.Mui-disabled': { background: 'rgba(127,255,0,0.15)', color: 'rgba(255,255,255,0.3)', boxShadow: 'none' },
      },
      containedError: { background: 'rgba(255,92,92,0.16)', color: C.danger, border: '1px solid rgba(255,92,92,0.4)', boxShadow: 'none', '&:hover': { background: 'rgba(255,92,92,0.26)' } },
      outlined: { borderColor: C.borderStrong, color: C.neon, '&:hover': { borderColor: C.neon, background: 'rgba(127,255,0,0.08)' } },
      text: { color: 'rgba(255,255,255,0.82)', '&:hover': { background: 'rgba(127,255,0,0.1)', color: C.neon } },
    },
  },
  MuiPaper: { styleOverrides: { root: { backgroundImage: 'none' } } },
  MuiDialog: {
    styleOverrides: {
      paper: { background: 'rgba(6,11,7,0.92)', backdropFilter: 'blur(22px)', border: `1px solid ${C.border}`, boxShadow: '0 0 60px rgba(127,255,0,0.12), 0 30px 80px rgba(0,0,0,0.7)', borderRadius: 18 },
    },
  },
  MuiDialogTitle: { styleOverrides: { root: { fontFamily, fontWeight: 700, letterSpacing: '-0.01em' } } },
  MuiDrawer: { styleOverrides: { paper: { background: 'rgba(4,9,5,0.88)', backdropFilter: 'blur(20px)', borderRight: `1px solid ${C.border}`, backgroundImage: 'none' } } },
  MuiAppBar: { styleOverrides: { root: { background: 'rgba(0,0,0,0.55)', backdropFilter: 'blur(18px)', borderBottom: `1px solid ${C.border}`, boxShadow: 'none', backgroundImage: 'none' } } },
  MuiTableCell: {
    styleOverrides: {
      root: { borderBottom: '1px solid rgba(127,255,0,0.09)', fontFamily },
      head: { color: C.text3, fontSize: 11, fontWeight: 700, textTransform: 'uppercase' as const, letterSpacing: '0.08em', background: 'rgba(127,255,0,0.04)' },
    },
  },
  MuiChip: { styleOverrides: { root: { fontWeight: 600, borderRadius: 9, fontFamily }, outlined: { borderColor: C.border } } },
  MuiOutlinedInput: {
    styleOverrides: {
      root: {
        borderRadius: 12, fontFamily, background: 'rgba(0,0,0,0.35)',
        '& fieldset': { borderColor: 'rgba(127,255,0,0.22)' },
        '&:hover fieldset': { borderColor: 'rgba(127,255,0,0.45)' },
        '&.Mui-focused fieldset': { borderColor: C.neon, boxShadow: '0 0 0 3px rgba(127,255,0,0.12)' },
      },
      input: { color: C.white, '&::placeholder': { color: C.text3, opacity: 1 } },
    },
  },
  MuiInputLabel: { styleOverrides: { root: { color: C.text2, fontFamily, '&.Mui-focused': { color: C.neon } } } },
  MuiFormHelperText: { styleOverrides: { root: { fontFamily, marginLeft: 2 } } },
  MuiTooltip: { styleOverrides: { tooltip: { background: '#0A140B', border: `1px solid ${C.border}`, color: C.white, fontFamily, fontSize: 12 }, arrow: { color: '#0A140B' } } },
  MuiMenu: { styleOverrides: { paper: { background: 'rgba(6,11,7,0.96)', backdropFilter: 'blur(20px)', border: `1px solid ${C.border}`, borderRadius: 14, minWidth: 180 } } },
  MuiMenuItem: { styleOverrides: { root: { fontFamily, fontSize: 14, '&:hover': { background: 'rgba(127,255,0,0.1)' }, '&.Mui-selected': { background: 'rgba(127,255,0,0.14)', color: C.neon } } } },
  MuiPopover: { styleOverrides: { paper: { background: 'rgba(6,11,7,0.96)', backdropFilter: 'blur(20px)', border: `1px solid ${C.border}`, borderRadius: 16 } } },
  MuiAlert: { styleOverrides: { root: { borderRadius: 12, fontFamily, alignItems: 'center' }, standardSuccess: { background: 'rgba(127,255,0,0.1)', color: C.neon, border: '1px solid rgba(127,255,0,0.3)' }, standardError: { background: 'rgba(255,92,92,0.1)', color: C.danger, border: '1px solid rgba(255,92,92,0.3)' }, standardWarning: { background: 'rgba(223,255,0,0.09)', color: C.lime, border: '1px solid rgba(223,255,0,0.3)' }, standardInfo: { background: 'rgba(27,94,32,0.22)', color: '#9CCC65', border: '1px solid rgba(127,255,0,0.2)' } } },
  MuiCircularProgress: { styleOverrides: { root: { color: C.neon } } },
  MuiSkeleton: { styleOverrides: { root: { background: 'rgba(127,255,0,0.08)' } } },
  MuiListItemButton: { styleOverrides: { root: { borderRadius: 12, margin: '2px 10px', '&.Mui-selected': { background: 'rgba(127,255,0,0.13)', color: C.neon, boxShadow: 'inset 0 0 0 1px rgba(127,255,0,0.25)', '&:hover': { background: 'rgba(127,255,0,0.18)' } }, '&:hover': { background: 'rgba(127,255,0,0.07)' } } } },
  MuiListItemIcon: { styleOverrides: { root: { color: 'inherit', minWidth: 38 } } },
  MuiListItemText: { styleOverrides: { primary: { fontFamily, fontSize: 14, fontWeight: 600 } } },
  MuiSwitch: { styleOverrides: { root: { '& .MuiSwitch-switchBase.Mui-checked': { color: C.neon }, '& .MuiSwitch-switchBase.Mui-checked + .MuiSwitch-track': { background: C.neon } } } },
  MuiCheckbox: { styleOverrides: { root: { color: 'rgba(127,255,0,0.4)', '&.Mui-checked': { color: C.neon } } } },
  MuiDivider: { styleOverrides: { root: { borderColor: 'rgba(127,255,0,0.12)' } } },
  MuiAvatar: { styleOverrides: { root: { background: C.green, color: C.neon, fontFamily, fontWeight: 700, border: '1px solid rgba(127,255,0,0.35)' } } },
  MuiBadge: { styleOverrides: { badge: { background: C.lime, color: '#001500', fontWeight: 700 } } },
  MuiTabs: { styleOverrides: { indicator: { background: C.neon, height: 3, borderRadius: 3, boxShadow: '0 0 12px rgba(127,255,0,0.6)' } } },
  MuiTab: { styleOverrides: { root: { textTransform: 'none' as const, fontFamily, fontWeight: 600, color: C.text2, '&.Mui-selected': { color: C.neon } } } },
  MuiLinearProgress: { styleOverrides: { root: { background: 'rgba(127,255,0,0.12)', borderRadius: 4 }, bar: { background: `linear-gradient(90deg, ${C.green}, ${C.neon})` } } },
};

export const darkTheme = createTheme({
  palette: {
    mode: 'dark',
    primary: { main: C.neon, contrastText: '#001500' },
    secondary: { main: C.lime, contrastText: '#001500' },
    success: { main: C.neon },
    warning: { main: C.lime },
    error: { main: C.danger },
    info: { main: '#9CCC65' },
    background: { default: C.black, paper: C.glass },
    text: { primary: C.white, secondary: C.text2 },
    divider: C.border,
  },
  shape,
  typography: {
    fontFamily,
    h1: { fontWeight: 800, letterSpacing: '-0.03em' }, h2: { fontWeight: 800, letterSpacing: '-0.02em' },
    h3: { fontWeight: 700, letterSpacing: '-0.02em' }, h4: { fontWeight: 700, letterSpacing: '-0.01em' },
    h5: { fontWeight: 700 }, h6: { fontWeight: 700 },
    subtitle1: { fontWeight: 600 }, subtitle2: { fontWeight: 600 },
    button: { textTransform: 'none' },
    body2: { color: C.text2 },
    caption: { color: C.text3 },
  },
  components: darkComponents,
});

/* Professional light theme: solid white surfaces, deep-green accents,
   high-contrast ink text. No neon-on-white, no transparent bleed. */
const L = {
  ink: '#0B1F0E',
  ink2: 'rgba(11,31,14,0.72)',
  ink3: 'rgba(11,31,14,0.55)',
  green: '#1B5E20',
  green2: '#2E7D32',
  border: 'rgba(27,94,32,0.18)',
  borderStrong: 'rgba(27,94,32,0.34)',
  surface: '#FFFFFF',
  tint: 'rgba(27,94,32,0.06)',
};

export const lightTheme = createTheme({
  palette: {
    mode: 'light',
    primary: { main: L.green, contrastText: '#FFFFFF' },
    secondary: { main: '#558B2F', contrastText: '#FFFFFF' },
    success: { main: L.green }, warning: { main: '#8D6E00' }, error: { main: '#C62828' }, info: { main: L.green2 },
    background: { default: '#F3F7F1', paper: L.surface },
    text: { primary: L.ink, secondary: L.ink2, disabled: L.ink3 },
    divider: L.border,
  },
  shape,
  typography: {
    fontFamily,
    h1: { fontWeight: 800, letterSpacing: '-0.03em' }, h2: { fontWeight: 800, letterSpacing: '-0.02em' },
    h3: { fontWeight: 700, letterSpacing: '-0.02em' }, h4: { fontWeight: 700, letterSpacing: '-0.01em' },
    h5: { fontWeight: 700 }, h6: { fontWeight: 700 },
    subtitle1: { fontWeight: 600 }, subtitle2: { fontWeight: 600 },
    button: { textTransform: 'none' }, body2: { color: L.ink2 }, caption: { color: L.ink3 },
  },
  components: {
    MuiCssBaseline: { styleOverrides: { body: { backgroundColor: '#F3F7F1', color: L.ink }, '*::-webkit-scrollbar-thumb': { background: 'rgba(27,94,32,0.28)', borderRadius: 8 } } },
    MuiButton: { styleOverrides: { root: { textTransform: 'none', fontWeight: 600, borderRadius: 12 }, containedPrimary: { background: `linear-gradient(135deg, ${L.green}, ${L.green2})`, boxShadow: '0 4px 16px rgba(27,94,32,0.28)', '&:hover': { background: `linear-gradient(135deg, #154A19, ${L.green})` } }, outlined: { borderColor: L.borderStrong, color: L.green, '&:hover': { borderColor: L.green, background: L.tint } }, text: { color: L.ink2, '&:hover': { background: L.tint, color: L.green } } } },
    MuiPaper: { styleOverrides: { root: { backgroundImage: 'none' } } },
    MuiAppBar: { styleOverrides: { root: { background: 'rgba(255,255,255,0.92)', backdropFilter: 'blur(14px)', borderBottom: `1px solid ${L.border}`, boxShadow: '0 1px 0 rgba(27,94,32,0.04)', color: L.ink, backgroundImage: 'none' } } },
    MuiDrawer: { styleOverrides: { paper: { background: L.surface, borderRight: `1px solid ${L.border}`, backgroundImage: 'none' } } },
    MuiDialog: { styleOverrides: { paper: { borderRadius: 18, background: L.surface, boxShadow: '0 24px 70px rgba(11,31,14,0.18)' } } },
    MuiOutlinedInput: { styleOverrides: { root: { borderRadius: 12, background: '#FFFFFF', '& fieldset': { borderColor: L.border }, '&:hover fieldset': { borderColor: L.borderStrong }, '&.Mui-focused fieldset': { borderColor: L.green } }, input: { color: L.ink } } },
    MuiInputLabel: { styleOverrides: { root: { color: L.ink2, '&.Mui-focused': { color: L.green } } } },
    MuiTableCell: { styleOverrides: { root: { borderBottom: `1px solid ${L.border}` }, head: { color: L.ink3, fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', background: L.tint } } },
    MuiChip: { styleOverrides: { root: { fontWeight: 600 } } },
    MuiTooltip: { styleOverrides: { tooltip: { background: L.ink, color: '#fff', fontSize: 12 }, arrow: { color: L.ink } } },
    MuiMenu: { styleOverrides: { paper: { background: L.surface, border: `1px solid ${L.border}`, borderRadius: 14, boxShadow: '0 12px 40px rgba(11,31,14,0.14)' } } },
    MuiMenuItem: { styleOverrides: { root: { fontSize: 14, '&:hover': { background: L.tint }, '&.Mui-selected': { background: L.tint, color: L.green } } } },
    MuiPopover: { styleOverrides: { paper: { background: L.surface, border: `1px solid ${L.border}`, borderRadius: 16, boxShadow: '0 12px 40px rgba(11,31,14,0.14)' } } },
    MuiListItemButton: { styleOverrides: { root: { borderRadius: 12, margin: '2px 10px', color: L.ink2, '&.Mui-selected': { background: L.tint, color: L.green, boxShadow: `inset 0 0 0 1px ${L.border}`, '&:hover': { background: 'rgba(27,94,32,0.1)' } }, '&:hover': { background: L.tint } } } },
    MuiListItemIcon: { styleOverrides: { root: { color: 'inherit', minWidth: 38 } } },
    MuiAvatar: { styleOverrides: { root: { background: L.green, color: '#FFFFFF', fontWeight: 700, border: 'none' } } },
    MuiBadge: { styleOverrides: { badge: { background: L.green, color: '#FFFFFF', fontWeight: 700 } } },
    MuiSwitch: { styleOverrides: { root: { '& .MuiSwitch-switchBase.Mui-checked': { color: L.green }, '& .MuiSwitch-switchBase.Mui-checked + .MuiSwitch-track': { background: L.green } } } },
    MuiCheckbox: { styleOverrides: { root: { color: L.ink3, '&.Mui-checked': { color: L.green } } } },
    MuiDivider: { styleOverrides: { root: { borderColor: L.border } } },
    MuiTabs: { styleOverrides: { indicator: { background: L.green, height: 3, borderRadius: 3 } } },
    MuiTab: { styleOverrides: { root: { textTransform: 'none', fontWeight: 600, color: L.ink2, '&.Mui-selected': { color: L.green } } } },
    MuiAlert: { styleOverrides: { root: { borderRadius: 12, alignItems: 'center' } } },
    MuiCircularProgress: { styleOverrides: { root: { color: L.green } } },
    MuiSkeleton: { styleOverrides: { root: { background: 'rgba(27,94,32,0.08)' } } },
    MuiLinearProgress: { styleOverrides: { root: { background: 'rgba(27,94,32,0.12)', borderRadius: 4 }, bar: { background: `linear-gradient(90deg, ${L.green}, ${L.green2})` } } },
  },
});

export function ThemeBridge({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const stored = typeof localStorage !== 'undefined' ? localStorage.getItem('obcrm-theme') : null;
  const mode = user?.theme ?? (stored === 'light' ? 'light' : 'dark');
  return (
    <ThemeProvider theme={mode === 'light' ? lightTheme : darkTheme}>
      <CssBaseline />
      {children}
    </ThemeProvider>
  );
}

export { monoFamily };
