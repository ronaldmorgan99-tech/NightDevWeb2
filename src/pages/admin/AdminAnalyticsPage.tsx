import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiJson } from '../../lib/api';
import TrendBadge from '../../components/TrendBadge';
import type { AdminTrends, Trend } from '../../lib/adminTrends';
import { 
  Users, 
  MessageSquare, 
  DollarSign,
  Activity
} from 'lucide-react';
import { 
  AreaChart, 
  Area, 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  ResponsiveContainer,
  BarChart,
  Bar,
  Cell
} from 'recharts';
import { motion } from 'motion/react';

interface AnalyticsResponse {
  stats?: {
    users?: number;
    posts?: number;
    threads?: number;
    revenue?: number;
  };
  registrations?: Array<{ date: string; count: number }>;
  orders?: Array<{ date: string; revenue: number }>;
  trends?: Partial<AdminTrends> | null;
}

const AdminAnalyticsPage: React.FC = () => {
  const { data, isLoading } = useQuery<AnalyticsResponse | null>({
    queryKey: ['admin-analytics'],
    queryFn: () => apiJson<AnalyticsResponse | null>('/api/admin/analytics')
  });

  if (isLoading) return <div className="animate-pulse space-y-8">{[1, 2, 3].map(i => <div key={i} className="h-64 bg-white/5 rounded-3xl" />)}</div>;
  const statsData = data?.stats ?? {};
  const registrations = Array.isArray(data?.registrations) ? data!.registrations : [];
  const orders = Array.isArray(data?.orders) ? data!.orders : [];

  const trends = data?.trends;
  const stats: Array<{ label: string; value: number | string; icon: React.ComponentType<{ className?: string }>; color: string; glow: string; trend?: Trend | null; trendLabel: string }> = [
    { label: 'Total Operatives', value: statsData.users ?? 0, icon: Users, color: 'text-neon-cyan', glow: 'neon-glow-cyan', trend: trends?.users, trendLabel: 'New users' },
    { label: 'Network Traffic', value: statsData.posts ?? 0, icon: MessageSquare, color: 'text-neon-purple', glow: 'neon-glow-purple', trend: trends?.posts, trendLabel: 'New posts' },
    { label: 'Active Sectors', value: statsData.threads ?? 0, icon: Activity, color: 'text-neon-green', glow: 'neon-glow-green', trend: trends?.threads, trendLabel: 'New threads' },
    { label: 'Black Market Revenue', value: `${(statsData.revenue ?? 0).toFixed(2)} CR`, icon: DollarSign, color: 'text-neon-yellow', glow: 'neon-glow-yellow', trend: trends?.revenue, trendLabel: 'Revenue' },
  ];

  return (
    <div className="space-y-8 lg:space-y-12 min-w-0">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <h1 className="text-3xl sm:text-4xl lg:text-5xl font-black text-white italic tracking-tighter uppercase leading-none mb-3 sm:mb-4 break-words">Network <span className="text-neon-cyan neon-glow-cyan">Analytics</span></h1>
          <p className="text-zinc-500 font-medium uppercase tracking-wide sm:tracking-widest text-[11px] sm:text-xs">Real-time Data Streams // System Performance Metrics</p>
        </div>
        <div className="flex items-center gap-4 px-4 sm:px-6 py-3 bg-white/5 border border-white/10 rounded-2xl w-full sm:w-auto max-lg:min-h-11">
          <div className="w-2 h-2 rounded-full bg-neon-green animate-pulse shadow-[0_0_10px_#39FF14]" />
          <span className="text-[10px] font-black text-zinc-400 uppercase tracking-widest">Live Uplink Active</span>
        </div>
      </div>

      {/* Quick Stats */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        {stats.map((stat, i) => (
          <motion.div 
            key={i}
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.1 }}
            className="cyber-card border-white/5 p-6 group"
          >
            <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
              <div className={`p-3 rounded-xl bg-white/5 border border-white/10 group-hover:border-current transition-colors ${stat.color}`}>
                <stat.icon className="w-6 h-6" />
              </div>
              <TrendBadge trend={stat.trend} windowDays={trends?.window_days} label={stat.trendLabel} />
            </div>
            <div className="space-y-1">
              <p className="text-[10px] font-black text-zinc-500 uppercase tracking-widest">{stat.label}</p>
              <p className={`text-2xl sm:text-3xl font-black italic tracking-tighter break-words ${stat.color} ${stat.glow}`}>{stat.value}</p>
            </div>
          </motion.div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        {/* Registration Trends */}
        <motion.div 
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          className="cyber-card border-white/5 p-4 sm:p-8 min-w-0"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 mb-6 sm:mb-8">
            <h3 className="text-lg sm:text-xl font-black text-white uppercase italic tracking-tight">Operative Onboarding</h3>
            <span className="text-[10px] font-black text-zinc-500 uppercase tracking-widest">Last 7 Cycles</span>
          </div>
          <div className="h-56 sm:h-80 w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={registrations}>
                <defs>
                  <linearGradient id="colorUsers" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#00f3ff" stopOpacity={0.3}/>
                    <stop offset="95%" stopColor="#00f3ff" stopOpacity={0}/>
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#ffffff05" vertical={false} />
                <XAxis 
                  dataKey="date" 
                  stroke="#ffffff20" 
                  fontSize={10} 
                  tickFormatter={(val) => val.split('-').slice(1).join('/')}
                />
                <YAxis stroke="#ffffff20" fontSize={10} width={36} />
                <Tooltip 
                  contentStyle={{ backgroundColor: '#0a0a0a', border: '1px solid #ffffff10', borderRadius: '12px' }}
                  itemStyle={{ color: '#00f3ff', fontSize: '10px', textTransform: 'uppercase', fontWeight: 'bold' }}
                />
                <Area 
                  type="monotone" 
                  dataKey="count" 
                  stroke="#00f3ff" 
                  strokeWidth={3}
                  fillOpacity={1} 
                  fill="url(#colorUsers)" 
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </motion.div>

        {/* Revenue Trends */}
        <motion.div 
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          className="cyber-card border-white/5 p-4 sm:p-8 min-w-0"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 mb-6 sm:mb-8">
            <h3 className="text-lg sm:text-xl font-black text-white uppercase italic tracking-tight">Market Liquidity</h3>
            <span className="text-[10px] font-black text-zinc-500 uppercase tracking-widest">Revenue Flow</span>
          </div>
          <div className="h-56 sm:h-80 w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={orders}>
                <CartesianGrid strokeDasharray="3 3" stroke="#ffffff05" vertical={false} />
                <XAxis 
                  dataKey="date" 
                  stroke="#ffffff20" 
                  fontSize={10} 
                  tickFormatter={(val) => val.split('-').slice(1).join('/')}
                />
                <YAxis stroke="#ffffff20" fontSize={10} width={36} />
                <Tooltip 
                  contentStyle={{ backgroundColor: '#0a0a0a', border: '1px solid #ffffff10', borderRadius: '12px' }}
                  itemStyle={{ color: '#39FF14', fontSize: '10px', textTransform: 'uppercase', fontWeight: 'bold' }}
                />
                <Bar dataKey="revenue" radius={[4, 4, 0, 0]}>
                  {orders.map((entry: any, index: number) => (
                    <Cell key={`cell-${index}`} fill={index % 2 === 0 ? '#39FF14' : '#39FF1480'} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          {orders.length === 0 && (
            <p className="mt-3 text-[10px] font-black text-zinc-600 uppercase tracking-widest text-center">
              No revenue records available yet
            </p>
          )}
        </motion.div>
      </div>
      {registrations.length === 0 && orders.length === 0 && (
        <div className="cyber-card border-white/5 p-8 text-center">
          <p className="text-xs font-black text-zinc-500 uppercase tracking-widest">
            Analytics uplink returned no chart data. Metrics shown above use safe defaults.
          </p>
        </div>
      )}
    </div>
  );
};

export default AdminAnalyticsPage;
