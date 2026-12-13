import React, { useState, useEffect } from 'react';
import { apiJson } from '../../lib/api';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { 
  Link2, 
  Globe, 
  MessageSquare, 
  Gamepad2, 
  Twitch, 
  Save, 
  CheckCircle2, 
  AlertCircle,
  Shield,
  Zap
} from 'lucide-react';
import { motion } from 'motion/react';

interface Setting {
  key: string;
  value: string;
  updated_at: string;
}

const INACTIVE_UPLINK_KEYS = new Set(['twitch_client_id', 'network_servers']);

const NotActiveBadge: React.FC = () => (
  <span className="ml-3 inline-block align-middle px-2 py-0.5 rounded border border-neon-pink/30 bg-neon-pink/10 text-[8px] font-black uppercase tracking-widest text-neon-pink">
    Not active yet
  </span>
);

type HealthLevel = 'online' | 'offline' | 'unknown';

interface AdminHealth {
  database: HealthLevel;
  steam_key_configured: boolean;
  steam_servers: HealthLevel;
}

const healthTone: Record<HealthLevel, string> = {
  online: 'text-neon-green',
  offline: 'text-red-500',
  unknown: 'text-zinc-500'
};

const formatHealthLevel = (level?: HealthLevel | null) => {
  if (level === 'online') return 'Online';
  if (level === 'offline') return 'Offline';
  return 'Unknown';
};

const AdminIntegrationsPage: React.FC = () => {
  const queryClient = useQueryClient();
  const [localSettings, setLocalSettings] = useState<Record<string, string>>({});
  const [isSaved, setIsSaved] = useState(false);

  const { data: settings, isLoading } = useQuery<Setting[]>({
    queryKey: ['admin-settings'],
    queryFn: () => apiJson<Setting[]>('/api/admin/settings')
  });

  const { data: health } = useQuery<AdminHealth>({
    queryKey: ['admin-health'],
    queryFn: () => apiJson<AdminHealth>('/api/admin/health')
  });

  useEffect(() => {
    if (settings) {
      const initial: Record<string, string> = {};
      settings.forEach(s => initial[s.key] = s.value);
      setLocalSettings(initial);
    }
  }, [settings]);

  const updateMutation = useMutation({
    mutationFn: (newSettings: { key: string, value: string }[]) => apiJson('/api/admin/settings', {
      method: 'POST',
      json: { settings: newSettings }
    }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-settings'] });
      setIsSaved(true);
      setTimeout(() => setIsSaved(false), 3000);
    }
  });

  const handleSave = () => {
    const payload = Object.entries(localSettings)
      .filter(([key]) => !INACTIVE_UPLINK_KEYS.has(key))
      .map(([key, value]) => ({ key, value: value as string }));
    updateMutation.mutate(payload);
  };

  if (isLoading) return <div className="animate-pulse space-y-8">{[1, 2, 3].map(i => <div key={i} className="h-48 bg-white/5 rounded-3xl" />)}</div>;

  const integrationGroups = [
    {
      title: 'Communication Uplinks',
      icon: MessageSquare,
      color: 'text-neon-cyan',
      items: [
        { key: 'discord_webhook_url', label: 'Discord Webhook URL', placeholder: 'https://discord.com/api/webhooks/...', type: 'password' },
        { key: 'x_account_url', label: 'X Account Link', placeholder: 'https://x.com/ronaldmorg69897', type: 'text' },
      ]
    },
    {
      title: 'Gaming Protocols',
      icon: Zap,
      color: 'text-orange-400',
      items: [
        { key: 'steam_api_key', label: 'Steam Web API Key', placeholder: '32-character hex key', type: 'password' },
        { key: 'twitch_client_id', label: 'Twitch Client ID', placeholder: 'Client ID from Twitch Dev Console', type: 'text', inactive: true },
        { key: 'network_servers', label: 'Network Servers JSON', placeholder: '[{"name":"Node Alpha","ip":"127.0.0.1:28015"}]', type: 'textarea', inactive: true },
      ]
    },
    {
      title: 'Core Identity',
      icon: Shield,
      color: 'text-emerald-400',
      items: [
        { key: 'site_name', label: 'Network Name', placeholder: 'NightRespawn', type: 'text' },
        { key: 'site_description', label: 'Network Broadcast Message', placeholder: 'Digital Underground', type: 'text' },
      ]
    }
  ];

  return (
    <div className="space-y-8 lg:space-y-12">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <h1 className="text-3xl sm:text-4xl lg:text-5xl font-black text-white italic tracking-tighter uppercase leading-none mb-3 sm:mb-4 break-words">System <span className="text-neon-cyan neon-glow-cyan">Uplinks</span></h1>
          <p className="text-zinc-500 font-medium uppercase tracking-wide sm:tracking-widest text-[11px] sm:text-xs">External Protocol Management // Secure Data Bridges</p>
        </div>
        <button 
          onClick={handleSave}
          disabled={updateMutation.isPending}
          className="cyber-button cyber-button-primary w-full lg:w-auto justify-center px-8 lg:px-10 py-4 flex items-center gap-3 relative overflow-hidden max-lg:min-h-11"
        >
          <Save className="w-5 h-5" />
          <span className="text-xs font-black uppercase tracking-widest">{updateMutation.isPending ? 'Syncing...' : 'Sync Protocols'}</span>
          {isSaved && (
            <motion.div 
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="absolute inset-0 bg-white flex items-center justify-center text-cyber-black font-black uppercase text-[10px] tracking-widest"
            >
              <CheckCircle2 className="w-4 h-4 mr-2" /> Protocols Synchronized
            </motion.div>
          )}
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        {integrationGroups.map((group, i) => (
          <motion.div 
            key={i}
            initial={{ opacity: 0, x: -20 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: i * 0.1 }}
            className="cyber-card border-white/5 p-4 sm:p-8 space-y-6 sm:space-y-8 min-w-0"
          >
            <div className="flex items-center gap-3 sm:gap-4 min-w-0">
              <div className={`p-3 sm:p-4 shrink-0 rounded-xl bg-white/5 border border-white/10 ${group.color} shadow-[0_0_15px_rgba(255,255,255,0.05)]`}>
                <group.icon className="w-6 h-6 sm:w-7 sm:h-7" />
              </div>
              <h3 className="text-xl sm:text-2xl font-black text-white uppercase italic tracking-tighter break-words min-w-0">{group.title}</h3>
            </div>

            <div className="space-y-6">
              {group.items.map((item) => (
                <div key={item.key} className="space-y-2">
                  <div className="flex flex-col gap-1 sm:flex-row sm:justify-between sm:items-center">
                    <label className="text-[10px] font-black uppercase tracking-widest text-zinc-500 min-w-0 break-words">
                      {item.label}
                      {item.inactive ? <NotActiveBadge /> : null}
                    </label>
                    <span className="text-[8px] font-mono text-zinc-700 uppercase tracking-widest break-all sm:shrink-0">Key: {item.key}</span>
                  </div>
                  <div className="relative group">
                    {item.type === 'textarea' ? (
                      <textarea
                        rows={6}
                        disabled={Boolean(item.inactive)}
                        className="w-full min-h-11 bg-cyber-black border border-white/10 rounded-xl px-4 py-3 sm:py-4 text-sm text-white focus:border-neon-cyan/50 outline-none transition-all resize-y disabled:opacity-50 disabled:cursor-not-allowed"
                        placeholder={item.placeholder}
                        value={localSettings[item.key] || ''}
                        onChange={(e) => setLocalSettings({ ...localSettings, [item.key]: e.target.value })}
                      />
                    ) : (
                      <input
                        type={item.type}
                        disabled={Boolean(item.inactive)}
                        className="w-full min-h-11 bg-cyber-black border border-white/10 rounded-xl px-4 py-3 sm:py-4 text-sm text-white focus:border-neon-cyan/50 outline-none transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                        placeholder={item.placeholder}
                        value={localSettings[item.key] || ''}
                        onChange={(e) => setLocalSettings({ ...localSettings, [item.key]: e.target.value })}
                      />
                    )}
                    <div className="absolute top-4 right-4 flex items-center opacity-0 group-hover:opacity-100 transition-opacity">
                      <Link2 className="w-4 h-4 text-zinc-600" />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </motion.div>
        ))}

        {/* System Status Card */}
        <motion.div 
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          className="cyber-card border-white/5 p-4 sm:p-8 bg-gradient-to-br from-white/[0.02] to-transparent min-w-0"
        >
          <div className="flex items-center gap-4 mb-8">
            <div className="p-3 rounded-xl bg-white/5 border border-white/10 text-neon-cyan">
              <Globe className="w-6 h-6" />
            </div>
            <h3 className="text-xl font-black text-white uppercase italic tracking-tight">Network Status</h3>
          </div>

          <div className="space-y-4" data-testid="network-status">
            {[
              { label: 'Database', status: formatHealthLevel(health?.database), color: healthTone[health?.database ?? 'unknown'] },
              { label: 'Steam API Key', status: health?.steam_key_configured ? 'Configured' : (health ? 'Not configured' : 'Unknown'), color: health?.steam_key_configured ? 'text-neon-green' : 'text-zinc-500' },
              { label: 'Steam Servers', status: formatHealthLevel(health?.steam_servers), color: healthTone[health?.steam_servers ?? 'unknown'] },
            ].map((stat) => (
              <div key={stat.label} className="flex flex-wrap items-center justify-between gap-2 p-4 bg-white/5 border border-white/10 rounded-xl">
                <span className="text-[10px] font-black text-zinc-400 uppercase tracking-widest">{stat.label}</span>
                <span className={`text-[10px] font-black uppercase tracking-widest ${stat.color}`}>{stat.status}</span>
              </div>
            ))}
          </div>

          <div className="mt-8 p-4 bg-neon-cyan/5 border border-neon-cyan/20 rounded-xl flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-neon-cyan flex-shrink-0 mt-0.5" />
            <p className="text-[10px] text-neon-cyan/80 uppercase tracking-widest leading-relaxed">
              Caution: Modifying system uplinks may disrupt real-time data flow. Ensure all protocol signatures are valid before synchronization.
            </p>
          </div>
        </motion.div>
      </div>
      {(settings?.length ?? 0) === 0 && (
        <div className="cyber-card border-white/5 p-6 text-center">
          <p className="text-[10px] font-black text-zinc-600 uppercase tracking-widest">
            Settings API returned empty data. Editable fields are running in local fallback mode.
          </p>
        </div>
      )}
    </div>
  );
};

export default AdminIntegrationsPage;
