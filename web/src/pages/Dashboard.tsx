import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTheme } from '@mui/material/styles';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, Legend, CartesianGrid } from 'recharts';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import TextField from '@mui/material/TextField';
import Chip from '@mui/material/Chip';
import GroupsRounded from '@mui/icons-material/GroupsRounded';
import TrendingUpRounded from '@mui/icons-material/TrendingUpRounded';
import CancelRounded from '@mui/icons-material/CancelRounded';
import HourglassTopRounded from '@mui/icons-material/HourglassTopRounded';
import { PLATFORM_LABELS, type DashboardSummary, type PresenceDTO } from '@obcrm/shared';
import { api, fmtDate } from '../lib/api';
import { OnlineDot, PlatformIcon, Skeleton, Empty, ErrorState } from '../components/ui';
import { ApiError } from '../lib/api';
import { CountUp, Stagger, Reveal } from '../motion';

const NEON = '#7FFF00', LIME = '#DFFF00', GREEN = '#1B5E20', RED = '#FF5C5C';

function StatCard({ icon: Icon, label, value, sub, color, lightColor, glow }: { icon: React.ComponentType<{ sx?: object }>; label: string; value: number; sub: string; color: string; lightColor: string; glow: string }) {
  const isLight = useTheme().palette.mode === 'light';
  const c = isLight ? lightColor : color;
  return (
    <div className="card stat-card stagger-item">
      <div className="glow" style={{ background: isLight ? 'rgba(27,94,32,0.08)' : glow }} />
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div className="label">{label}</div>
        <Box sx={{ width: 38, height: 38, borderRadius: '11px', display: 'grid', placeItems: 'center', background: `${c}18`, border: `1px solid ${c}33`, color: c }}><Icon sx={{ fontSize: 20 }} /></Box>
      </Box>
      <div className="value" style={{ background: `linear-gradient(135deg, ${isLight ? '#0B1F0E' : '#FFFFFF'} 20%, ${c})`, WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent', backgroundClip: 'text' }}>
        <CountUp value={value} />
      </div>
      <div className="sub">{sub}</div>
    </div>
  );
}

export default function Dashboard() {
  const isLight = useTheme().palette.mode === 'light';
  const [range, setRange] = useState({ from: new Date(Date.now() - 29 * 86400_000).toISOString().slice(0, 10), to: new Date().toISOString().slice(0, 10) });
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['dashboard', range],
    queryFn: () => api<DashboardSummary>(`/dashboard/summary?from=${range.from}&to=${range.to}`),
    refetchInterval: 30_000,
  });
  const { data: presence } = useQuery({
    queryKey: ['presence'],
    queryFn: () => api<{ items: (PresenceDTO & { status: string })[] }>('/presence'),
    refetchInterval: 20_000,
  });

  if (isLoading) return <div className="card"><Skeleton rows={6} /></div>;
  if (isError || !data) return <div className="card"><ErrorState message={error instanceof ApiError ? error.message : undefined} onRetry={() => void refetch()} /></div>;

  const tick = isLight ? 'rgba(11,31,14,0.62)' : 'rgba(255,255,255,0.5)';
  const gridStroke = isLight ? 'rgba(27,94,32,0.12)' : 'rgba(127,255,0,0.1)';
  const tooltipStyle = isLight
    ? { background: '#FFFFFF', border: '1px solid rgba(27,94,32,0.25)', borderRadius: 10, fontSize: 12, color: '#0B1F0E', boxShadow: '0 8px 30px rgba(11,31,14,0.15)' }
    : { background: 'rgba(6,11,7,0.95)', border: '1px solid rgba(127,255,0,0.3)', borderRadius: 10, fontSize: 12, color: '#fff', boxShadow: '0 8px 30px rgba(0,0,0,0.5)' };
  const totalGrad = isLight ? ['#1B5E20', '#2E7D32'] : [GREEN, NEON];
  const convGrad = isLight ? ['#558B2F', '#7CB342'] : [NEON, LIME];
  const wheel = { converted: isLight ? '#1B5E20' : NEON, notConverted: isLight ? '#C62828' : RED, open: isLight ? 'rgba(11,31,14,0.16)' : 'rgba(255,255,255,0.22)' };
  const convText = isLight ? '#1B5E20' : NEON;

  const barData = data.platforms.map((p) => ({ name: PLATFORM_LABELS[p.platform], Total: p.total, Converted: p.converted }));
  const wheelData = [
    { name: 'Converted', value: data.converted, color: wheel.converted },
    { name: 'Not Converted', value: data.notConverted, color: wheel.notConverted },
    { name: 'Open', value: data.open, color: wheel.open },
  ].filter((d) => d.value > 0);

  return (
    <div>
      <Reveal>
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5, alignItems: 'center', mb: 2.5 }}>
          <Typography sx={{ fontSize: 12.5, color: 'text.secondary', fontWeight: 600 }}>Date range</Typography>
          <TextField type="date" size="small" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} sx={{ width: 160 }} InputLabelProps={{ shrink: true }} />
          <Typography sx={{ color: 'text.disabled' }}>→</Typography>
          <TextField type="date" size="small" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} sx={{ width: 160 }} InputLabelProps={{ shrink: true }} />
          <Box sx={{ flex: 1 }} />
          <Chip label={`${fmtDate(range.from)} – ${fmtDate(range.to)}`} size="small" variant="outlined" sx={{ borderColor: isLight ? 'rgba(27,94,32,0.3)' : 'rgba(127,255,0,0.3)', color: 'primary.main' }} />
        </Box>
      </Reveal>

      <Stagger className="grid cols-4">
        <StatCard icon={GroupsRounded} label="Total Leads" value={data.totalLeads} sub={`${data.todayNew} new today`} color={NEON} lightColor={GREEN} glow="rgba(127,255,0,0.16)" />
        <StatCard icon={TrendingUpRounded} label="Converted" value={data.converted} sub={`${data.conversionRate}% conversion rate`} color={NEON} lightColor={GREEN} glow="rgba(127,255,0,0.2)" />
        <StatCard icon={CancelRounded} label="Not Converted" value={data.notConverted} sub="closed lost" color={RED} lightColor="#C62828" glow="rgba(255,92,92,0.14)" />
        <StatCard icon={HourglassTopRounded} label="Open" value={data.open} sub="in pipeline" color={LIME} lightColor="#558B2F" glow="rgba(223,255,0,0.14)" />
      </Stagger>

      <Box className="grid cols-2" sx={{ mt: 2 }}>
        <Reveal delay={0.1}>
          <div className="card">
            <div className="card-title">Leads by platform <Chip label="bar" size="small" sx={{ height: 20, fontSize: 10, background: isLight ? 'rgba(27,94,32,0.08)' : 'rgba(127,255,0,0.1)', color: 'primary.main' }} /></div>
            {barData.length === 0 ? <Empty title="No data in this range" /> : (
              <div className="chart-box">
                <ResponsiveContainer>
                  <BarChart data={barData} margin={{ top: 4, right: 8, left: -18, bottom: 0 }}>
                    <defs>
                      <linearGradient id="gTotal" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={totalGrad[0]} /><stop offset="100%" stopColor={totalGrad[1]} /></linearGradient>
                      <linearGradient id="gConv" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={convGrad[0]} /><stop offset="100%" stopColor={convGrad[1]} /></linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                    <XAxis dataKey="name" tick={{ fontSize: 10.5, fill: tick }} interval={0} angle={-28} textAnchor="end" height={58} axisLine={{ stroke: gridStroke }} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: tick }} allowDecimals={false} axisLine={false} tickLine={false} />
                    <Tooltip contentStyle={tooltipStyle} cursor={{ fill: isLight ? 'rgba(27,94,32,0.06)' : 'rgba(127,255,0,0.06)' }} />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="Total" fill="url(#gTotal)" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="Converted" fill="url(#gConv)" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </Reveal>
        <Reveal delay={0.18}>
          <div className="card">
            <div className="card-title">Conversion wheel <Chip label="outcomes" size="small" sx={{ height: 20, fontSize: 10, background: isLight ? 'rgba(27,94,32,0.08)' : 'rgba(223,255,0,0.1)', color: isLight ? 'primary.main' : '#DFFF00' }} /></div>
            {wheelData.length === 0 ? <Empty title="No outcomes yet" /> : (
              <div className="chart-box">
                <ResponsiveContainer>
                  <PieChart>
                    <Pie data={wheelData} dataKey="value" nameKey="name" innerRadius="54%" outerRadius="80%" paddingAngle={4} stroke={isLight ? '#FFFFFF' : 'rgba(0,0,0,0.4)'} strokeWidth={2}>
                      {wheelData.map((d) => <Cell key={d.name} fill={d.color} />)}
                    </Pie>
                    <Tooltip contentStyle={tooltipStyle} />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </Reveal>
      </Box>

      <Box className="grid cols-2" sx={{ mt: 2 }}>
        <Reveal delay={0.1}>
          <div className="card">
            <div className="card-title">Platform breakdown <Typography component="span" sx={{ fontSize: 11.5, color: 'text.secondary' }}>Total · Converted</Typography></div>
            {data.platforms.length === 0 ? <Empty title="No leads in range" /> : data.platforms.map((p) => (
              <Box key={p.platform} sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', py: 1, borderBottom: isLight ? '1px solid rgba(27,94,32,0.1)' : '1px solid rgba(127,255,0,0.08)' }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.2 }}><PlatformIcon platform={p.platform} /><Typography sx={{ fontSize: 13.5 }}>{PLATFORM_LABELS[p.platform]}</Typography></Box>
                <Typography sx={{ fontSize: 13.5 }}><strong>{p.total}</strong><Box component="span" sx={{ color: 'text.disabled' }}> · </Box><strong style={{ color: convText }}>{p.converted}</strong></Typography>
              </Box>
            ))}
          </div>
        </Reveal>
        <Reveal delay={0.18}>
          <div className="card">
            <div className="card-title">Team status <Typography component="span" sx={{ fontSize: 11.5, color: 'text.secondary' }}>live · 20s</Typography></div>
            {!presence?.items.length ? <Empty title="No employees yet" sub="Add up to 2 employees from the Employees page." /> : presence.items.map((e) => (
              <Box key={e.userId} sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', py: 1.1, borderBottom: isLight ? '1px solid rgba(27,94,32,0.1)' : '1px solid rgba(127,255,0,0.08)' }}>
                <Typography sx={{ fontSize: 13.5 }}><strong>{e.name}</strong> <Box component="span" sx={{ color: 'text.secondary', fontSize: 12 }}>@{e.username}</Box></Typography>
                <OnlineDot online={e.online && e.status === 'active'} />
              </Box>
            ))}
          </div>
        </Reveal>
      </Box>
    </div>
  );
}
