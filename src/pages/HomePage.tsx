import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { MessageSquare, ChevronRight, Users, Gamepad2, Server, Globe, Newspaper, Pin } from 'lucide-react';
import { motion } from 'motion/react';
import { fetchNews, newsExcerpt, formatNewsDate, type NewsItem } from '../lib/news';
import { AuthorLink } from '../components/UserAvatar';
import { fetchServerList, summarizeNetworkStatus, type NetworkServer } from '../lib/networkStatus';

interface CommunityStats {
  users: number;
  threads: number;
  posts: number;
  total_servers: number;
  online_servers: number;
  active_players: number;
}

/**
 * Home landing page (route "/"): hero, latest news, live network nodes, community stats
 * and calls to action. The forum index lives on its own page at /forums (ForumsPage).
 */
const HomePage: React.FC = () => {
  const { data: communityStats, isLoading: isStatsLoading, isError: isStatsError } = useQuery<CommunityStats>({
    queryKey: ['community-stats'],
    queryFn: async () => {
      const res = await fetch('/api/community/stats');

      if (!res.ok) {
        throw new Error(`Failed to load community stats (${res.status})`);
      }

      return res.json();
    },
    staleTime: 60_000,
    retry: 1
  });

  const { data: liveServers, isLoading: isServersLoading, isError: isServersError } = useQuery<NetworkServer[]>({
    queryKey: ['servers'],
    refetchInterval: 10000,
    queryFn: fetchServerList
  });
  const networkStatus = summarizeNetworkStatus(liveServers, { isLoading: isServersLoading, isError: isServersError });
  const bannerTone = {
    online: { box: 'bg-neon-green/10 border-neon-green/30', dot: 'bg-neon-green animate-pulse shadow-[0_0_8px_#39ff14]', text: 'text-neon-green' },
    offline: { box: 'bg-red-500/10 border-red-500/30', dot: 'bg-red-500', text: 'text-red-400' },
    checking: { box: 'bg-amber-400/10 border-amber-400/30', dot: 'bg-amber-400 animate-pulse', text: 'text-amber-300' },
    unknown: { box: 'bg-zinc-500/10 border-zinc-500/30', dot: 'bg-zinc-400', text: 'text-zinc-300' }
  }[networkStatus.state];

  const { data: news, isLoading: isNewsLoading, isError: isNewsError } = useQuery<NewsItem[]>({
    queryKey: ['homepage-news'],
    queryFn: () => fetchNews(4),
    staleTime: 60_000,
    retry: 1
  });

  const statsUnavailable = isStatsLoading || isStatsError;
  const activePlayersLabel = statsUnavailable ? 'Stats unavailable' : `${communityStats?.active_players ?? 0} ONLINE`;
  const totalServersLabel = statsUnavailable ? 'Stats unavailable' : `${communityStats?.total_servers ?? 0} NODES`;
  const usersLabel = statsUnavailable ? 'Stats unavailable' : (communityStats?.users ?? 0).toLocaleString('en-US');
  const postsLabel = statsUnavailable ? 'Stats unavailable' : (communityStats?.posts ?? 0).toLocaleString('en-US');
  const onlineServersLabel = statsUnavailable ? 'Stats unavailable' : (communityStats?.online_servers ?? 0).toLocaleString('en-US');

  return (
    <div className="space-y-12">
      {/* Hero Section */}
      <section className="relative min-h-[500px] rounded-[2.5rem] overflow-hidden border border-neon-cyan/20 group shadow-[0_0_50px_rgba(0,243,255,0.1)]">
        {/* Background Image */}
        <div className="absolute inset-0">
          <img 
            src="https://i.imgur.com/d4K1jQB.jpeg" 
            alt="Cyberpunk City" 
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-1000 opacity-100"
            referrerPolicy="no-referrer"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-cyber-bg/80 via-cyber-bg/20 to-transparent" />
          <div className="absolute inset-0 bg-gradient-to-t from-cyber-bg/60 via-transparent to-transparent" />
          <div
            aria-hidden="true"
            className="absolute bottom-0 left-0 right-0 h-40 pointer-events-none mix-blend-overlay bg-gradient-to-t from-cyber-bg/80 via-cyber-bg/20 to-transparent"
          />
        </div>
        
        <div className="relative z-10 h-full flex flex-col justify-center p-12 md:p-20 max-w-4xl">
          <div
            className={`inline-flex items-center gap-2 px-4 py-1.5 border rounded-full mb-8 backdrop-blur-md ${bannerTone.box}`}
            role="status"
            data-testid="home-status-banner"
            data-status={networkStatus.state}
          >
            <div className={`w-2 h-2 rounded-full ${bannerTone.dot}`} />
            <span className={`text-[10px] uppercase font-black tracking-[0.3em] ${bannerTone.text}`}>{networkStatus.label}</span>
          </div>
          
          <h1 className="flex flex-col gap-2 mb-8">
            <span className="text-5xl md:text-7xl font-black tracking-tighter text-white uppercase italic leading-none">
              THE DIGITAL
            </span>
            <span className="text-6xl md:text-8xl font-black tracking-tighter uppercase italic leading-none text-gradient-pink-blue py-2">
              UNDERGROUND
            </span>
          </h1>
          
          <p className="text-zinc-300 text-lg md:text-xl leading-relaxed max-w-2xl font-medium mb-10 drop-shadow-md">
            Welcome to the ultimate digital frontier. Our community fuses high-stakes CS2 tactical ops, brutal Rust survival raids, and sprawling Minecraft empires into one seamless, neon-lit universe. Connect, compete, and conquer.
          </p>
          
          <div className="flex flex-wrap gap-6">
            <Link to="/register" className="btn-neon-cyan px-10 py-4 text-base">
              <span className="glitch-text" data-text="Initialize Access">Initialize Access</span>
            </Link>
            <Link to="/servers" className="btn-neon-magenta px-10 py-4 text-base">
              <span className="glitch-text" data-text="Join Servers">Join Servers</span>
            </Link>
            <Link to="/members" className="btn-holographic px-10 py-4 text-base">
              Scan Network
            </Link>
          </div>
        </div>

        {/* Latency is shown only when the live server check actually measured one. */}
        {networkStatus.state === 'online' && networkStatus.latencyMs !== null && (
          <div className="absolute bottom-10 right-10 hidden md:block opacity-60" data-testid="home-latency">
            <div className="text-[10px] font-mono text-neon-cyan uppercase tracking-widest">
              LATENCY: {networkStatus.latencyMs}MS
            </div>
          </div>
        )}
      </section>

      {/* Latest News */}
      {!isNewsError && (isNewsLoading || (news && news.length > 0)) && (
        <motion.section
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="space-y-6"
        >
          <div className="flex items-end justify-between px-4">
            <div>
              <h2 className="text-2xl font-black text-white flex items-center gap-3 italic tracking-tighter">
                <Newspaper className="w-6 h-6 text-neon-magenta animate-pulse" />
                LATEST NEWS
              </h2>
              <div className="h-[2px] w-12 bg-neon-magenta mt-2" />
            </div>
            <Link to="/news" className="text-xs uppercase tracking-[0.2em] font-black text-neon-cyan hover:text-white transition-colors flex items-center gap-1">
              All News <ChevronRight className="w-4 h-4" />
            </Link>
          </div>

          {isNewsLoading ? (
            <div className="grid gap-4 sm:grid-cols-2">
              {[1, 2].map(i => (
                <div key={i} className="h-32 bg-white/5 rounded-2xl animate-pulse" />
              ))}
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {news?.map((item) => (
                <Link
                  key={item.id}
                  to={`/threads/${item.id}`}
                  className="glitch-card group relative flex flex-col gap-3 p-6 bg-cyber-dark/40 backdrop-blur-sm border border-white/5 rounded-2xl hover:border-neon-magenta/30 transition-all duration-500 overflow-hidden"
                >
                  <div className="absolute inset-0 bg-gradient-to-r from-neon-magenta/0 via-neon-magenta/[0.03] to-neon-magenta/0 translate-x-[-100%] group-hover:translate-x-[100%] transition-transform duration-1000" />
                  <div className="relative z-10 flex items-center gap-2 text-[10px] uppercase tracking-[0.2em] font-black text-zinc-500">
                    {item.is_pinned ? <Pin className="w-3 h-3 text-neon-magenta" /> : <Newspaper className="w-3 h-3 text-neon-cyan" />}
                    <span>{formatNewsDate(item.created_at)}</span>
                    <span className="text-zinc-700">//</span>
                    <AuthorLink nested userId={item.author_id} name={item.author_name} avatar={item.author_avatar} size="xs" nameClassName="text-zinc-400 hover:text-neon-cyan" />
                  </div>
                  <h3 className="relative z-10 text-lg font-black text-zinc-200 group-hover:text-white transition-colors italic tracking-tight line-clamp-1">
                    {item.title}
                  </h3>
                  <p className="relative z-10 text-zinc-500 text-sm font-medium line-clamp-2">
                    {newsExcerpt(item.excerpt)}
                  </p>
                </Link>
              ))}
            </div>
          )}
        </motion.section>
      )}

      {/* Browse forums */}
      <section className="glitch-card relative p-8 rounded-3xl bg-cyber-dark/40 border border-white/5 overflow-hidden">
        <div className="relative z-10 flex flex-col md:flex-row items-center justify-between gap-6">
          <div className="flex items-center gap-6">
            <div className="w-16 h-16 bg-cyber-black border border-neon-magenta/30 rounded-2xl flex items-center justify-center">
              <MessageSquare className="w-8 h-8 text-neon-magenta" />
            </div>
            <div>
              <h2 className="text-2xl font-black text-white italic tracking-tighter uppercase">Community Forums</h2>
              <p className="text-zinc-500 text-sm font-medium mt-1">Announcements, general discussion and game-specific boards.</p>
            </div>
          </div>
          <Link to="/forums" className="btn-neon-magenta px-8 py-3 text-xs flex items-center gap-2 whitespace-nowrap" data-testid="home-browse-forums">
            Browse forums <ChevronRight className="w-4 h-4" />
          </Link>
        </div>
      </section>

      {/* Live Network Nodes */}
      <motion.section
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="glitch-card relative p-8 rounded-3xl bg-gradient-to-r from-neon-cyan/10 via-cyber-black/40 to-neon-magenta/10 border border-white/5 overflow-hidden group"
      >
        <div className="absolute inset-0 bg-grid-white/[0.02] bg-[length:20px_20px]" />
        <div className="relative z-10 flex flex-col md:flex-row items-center justify-between gap-8">
          <div className="flex items-center gap-6">
            <div className="w-16 h-16 bg-cyber-black border border-neon-cyan/30 rounded-2xl flex items-center justify-center shadow-[0_0_20px_rgba(0,243,255,0.1)] group-hover:shadow-[0_0_30px_rgba(0,243,255,0.2)] transition-all">
              <Server className="w-8 h-8 text-neon-cyan" />
            </div>
            <div>
              <h2 className="text-2xl font-black text-white italic tracking-tighter uppercase">LIVE NETWORK NODES</h2>
              <p className="text-zinc-500 text-sm font-medium mt-1">Direct access to our high-performance game servers.</p>
            </div>
          </div>
          
          <div className="flex items-center gap-8">
              <div className="hidden lg:flex items-center gap-4">
                <div className="text-right">
                <p className="text-xs font-black text-neon-green uppercase tracking-widest">{activePlayersLabel}</p>
                <p className="text-[8px] text-zinc-600 uppercase font-bold">Active Operatives</p>
              </div>
              <div className="w-[1px] h-8 bg-white/10" />
              <div className="text-right">
                <p className="text-xs font-black text-neon-cyan uppercase tracking-widest">{totalServersLabel}</p>
                <p className="text-[8px] text-zinc-600 uppercase font-bold">Global Network</p>
              </div>
            </div>
            
            <Link to="/servers" className="btn-neon-cyan px-8 py-3 text-xs flex items-center gap-2">
              <Globe className="w-4 h-4" />
              VIEW ALL SERVERS
            </Link>
          </div>
        </div>
      </motion.section>

      {/* Stats Section */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-6 py-20 border-t border-white/5 relative">
        <div className="absolute inset-0 bg-gradient-to-b from-neon-cyan/[0.02] to-transparent pointer-events-none" />
        <div className="glitch-card p-10 bg-cyber-dark/40 backdrop-blur-md border border-white/5 rounded-3xl text-center group hover:border-neon-cyan/30 transition-all duration-500 relative overflow-hidden">
          <div className="absolute inset-0 bg-gradient-to-br from-neon-cyan/5 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
          <div className="relative z-10">
            <div className="w-16 h-16 bg-neon-cyan/10 rounded-2xl flex items-center justify-center mx-auto mb-6 group-hover:scale-110 transition-transform">
              <Users className="w-8 h-8 text-neon-cyan" />
            </div>
            <h4 className="text-4xl font-black text-white italic tracking-tighter">{usersLabel}</h4>
            <p className="text-zinc-500 text-[10px] uppercase tracking-[0.3em] font-black mt-2">Active Operatives</p>
          </div>
        </div>
        <div className="glitch-card p-10 bg-cyber-dark/40 backdrop-blur-md border border-white/5 rounded-3xl text-center group hover:border-neon-pink/30 transition-all duration-500 relative overflow-hidden">
          <div className="absolute inset-0 bg-gradient-to-br from-neon-pink/5 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
          <div className="relative z-10">
            <div className="w-16 h-16 bg-neon-pink/10 rounded-2xl flex items-center justify-center mx-auto mb-6 group-hover:scale-110 transition-transform">
              <MessageSquare className="w-8 h-8 text-neon-pink" />
            </div>
            <h4 className="text-4xl font-black text-white italic tracking-tighter">{postsLabel}</h4>
            <p className="text-zinc-500 text-[10px] uppercase tracking-[0.3em] font-black mt-2">Data Transmissions</p>
          </div>
        </div>
        <div className="glitch-card p-10 bg-cyber-dark/40 backdrop-blur-md border border-white/5 rounded-3xl text-center group hover:border-neon-green/30 transition-all duration-500 relative overflow-hidden">
          <div className="absolute inset-0 bg-gradient-to-br from-neon-green/5 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
          <div className="relative z-10">
            <div className="w-16 h-16 bg-neon-green/10 rounded-2xl flex items-center justify-center mx-auto mb-6 group-hover:scale-110 transition-transform">
              <Gamepad2 className="w-8 h-8 text-neon-green" />
            </div>
            <h4 className="text-4xl font-black text-white italic tracking-tighter">{onlineServersLabel}</h4>
            <p className="text-zinc-500 text-[10px] uppercase tracking-[0.3em] font-black mt-2">Uplinks Active</p>
          </div>
        </div>
      </section>
    </div>
  );
};

export default HomePage;
