import React, { useEffect, useMemo, useState } from 'react';
import {
  DEFAULT_GUILD_ID,
  FALLBACK_INVITE,
  isBotName,
  memberInitial,
  resolveInvite,
  sortChannels,
  widgetJsonUrl
} from '../lib/discordWidget.ts';

const DiscordIcon = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M19.27 4.57c-1.3-.6-2.7-1.04-4.19-1.3-.17.3-.37.63-.5.94-1.58-.24-3.15-.24-4.7 0-.13-.31-.33-.64-.5-.94-1.49.26-2.89.7-4.19 1.3C2.56 8.53 1.64 12.39 2.02 16.23c1.79 1.32 3.53 2.12 5.24 2.65.42-.58.8-1.21 1.12-1.88-.62-.23-1.21-.53-1.77-.88.15-.11.29-.22.43-.34 3.42 1.58 7.13 1.58 10.5 0 .14.12.28.23.43.34-.56.35-1.15.65-1.77.88.32.67.7 1.3 1.12 1.88 1.71-.53 3.45-1.33 5.24-2.65.46-4.4-.7-8.22-3.04-11.66zM8.47 13.42c-.99 0-1.81-.91-1.81-2.03s.8-2.03 1.81-2.03c1.02 0 1.83.91 1.81 2.03-.02 1.12-.8 2.03-1.81 2.03zm7.06 0c-.99 0-1.81-.91-1.81-2.03s.8-2.03 1.81-2.03c1.02 0 1.83.91 1.81 2.03 0 1.12-.8 2.03-1.81 2.03z" />
  </svg>
);

export type DiscordWidgetMember = {
  id: string;
  username: string;
  status?: string;
  avatar_url?: string | null;
};

export type DiscordWidgetChannel = {
  id: string;
  name: string;
  position?: number;
};

export type DiscordWidgetData = {
  name: string;
  instant_invite?: string | null;
  presence_count?: number;
  channels?: DiscordWidgetChannel[];
  members?: DiscordWidgetMember[];
};

export type DiscordWidgetProps = {
  guildId?: string;
  fallbackInvite?: string;
  className?: string;
};

const MemberAvatar: React.FC<{ name: string; src?: string | null }> = ({ name, src }) => {
  const [failed, setFailed] = useState(false);

  return (
    <span className="relative inline-flex h-9 w-9 shrink-0">
      <span className="inline-flex h-9 w-9 items-center justify-center overflow-hidden rounded-[10px] border border-white/10 bg-cyber-black text-xs font-black text-white">
        {src && !failed ? (
          <img
            src={src}
            alt=""
            className="h-full w-full object-cover"
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setFailed(true)}
          />
        ) : (
          <span aria-hidden="true">{memberInitial(name)}</span>
        )}
      </span>
      <span
        className="absolute -right-0.5 -bottom-0.5 h-2.5 w-2.5 rounded-full border-2 border-cyber-dark bg-neon-green shadow-[0_0_8px_rgba(57,255,20,0.8)]"
        aria-hidden="true"
      />
    </span>
  );
};

const WidgetShell: React.FC<{ className?: string; children: React.ReactNode; label: string }> = ({
  className = '',
  children,
  label
}) => (
  <article
    aria-label={label}
    className={`relative overflow-hidden rounded-2xl border border-white/10 bg-cyber-dark/80 backdrop-blur-xl ${className}`}
    style={{
      backgroundImage:
        'radial-gradient(120% 80% at 50% -20%, rgba(0, 243, 255, 0.07) 0%, transparent 60%), linear-gradient(180deg, rgba(255, 255, 255, 0.045) 0%, rgba(255, 255, 255, 0) 38%, rgba(0, 0, 0, 0.28) 100%)',
      boxShadow:
        'inset 0 1px 0 rgba(255, 255, 255, 0.1), 0 8px 16px -6px rgba(0, 0, 0, 0.6), 0 28px 56px -20px rgba(0, 0, 0, 0.95), 0 0 40px -8px rgba(188, 19, 254, 0.22)'
    }}
  >
    <div className="pointer-events-none absolute inset-x-0 top-0 z-[2] h-px bg-gradient-to-r from-transparent via-neon-cyan/70 to-transparent" />
    <div className="pointer-events-none absolute -top-20 -right-16 h-52 w-52 rounded-full bg-neon-purple/20 blur-[80px]" />
    <div className="pointer-events-none absolute -bottom-24 -left-16 h-52 w-52 rounded-full bg-neon-cyan/15 blur-[80px]" />
    <div className="relative z-[1] flex flex-col gap-4 p-5">{children}</div>
  </article>
);

const JoinButton: React.FC<{ href: string }> = ({ href }) => (
  <a
    href={href}
    target="_blank"
    rel="noopener noreferrer"
    className="btn-neon-cyan group flex w-full items-center justify-center gap-2.5 rounded-xl px-4 py-3.5 text-xs"
  >
    <DiscordIcon className="h-[18px] w-[18px]" />
    Join Server
  </a>
);

export default function DiscordWidget({
  guildId = DEFAULT_GUILD_ID,
  fallbackInvite = FALLBACK_INVITE,
  className = ''
}: DiscordWidgetProps) {
  const [data, setData] = useState<DiscordWidgetData | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');

  useEffect(() => {
    const controller = new AbortController();
    setStatus('loading');

    fetch(widgetJsonUrl(guildId), { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(`Widget ${res.status}`);
        }
        const json = (await res.json()) as DiscordWidgetData;
        setData(json);
        setStatus('ready');
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setStatus('error');
      });

    return () => controller.abort();
  }, [guildId]);

  const channels = useMemo(
    () => sortChannels(data?.channels ?? []),
    [data]
  );
  const members = data?.members ?? [];
  const online = data?.presence_count ?? members.length;
  const invite = resolveInvite(data?.instant_invite, fallbackInvite);
  const serverName = data?.name || 'NightRespawn';

  if (status === 'loading') {
    return (
      <WidgetShell className={className} label="Loading Discord widget">
        <div className="flex items-center gap-3.5" aria-busy="true">
          <div className="h-12 w-12 animate-pulse rounded-[14px] border-2 border-neon-purple/40 bg-cyber-black" />
          <div className="flex flex-1 flex-col gap-2">
            <div className="h-5 w-40 animate-pulse rounded bg-white/10" />
            <div className="h-3 w-24 animate-pulse rounded bg-white/5" />
          </div>
        </div>
        <div className="h-11 animate-pulse rounded-xl bg-white/5" />
        <div className="space-y-2">
          <div className="h-9 animate-pulse rounded-xl bg-white/5" />
          <div className="h-9 animate-pulse rounded-xl bg-white/5" />
        </div>
        <div className="h-12 animate-pulse rounded-xl bg-neon-cyan/10" />
      </WidgetShell>
    );
  }

  if (status === 'error' || !data) {
    return (
      <WidgetShell className={className} label="Discord widget unavailable">
        <div className="flex items-center gap-3.5">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[14px] border-2 border-neon-purple/50 bg-cyber-black text-neon-purple shadow-[0_0_22px_rgba(145,70,255,0.35)]">
            <DiscordIcon className="h-6 w-6" />
          </div>
          <div>
            <h3 className="text-xl font-extrabold italic tracking-tighter text-white uppercase [text-shadow:0_0_12px_rgba(188,19,254,0.55)]">
              NightRespawn
            </h3>
            <p className="mt-1 text-[10px] font-bold uppercase tracking-[0.22em] text-zinc-500">
              Widget offline
            </p>
          </div>
        </div>
        <p className="text-xs font-medium leading-relaxed text-zinc-400">
          The live member list couldn&apos;t be loaded. You can still join the server directly.
        </p>
        <JoinButton href={fallbackInvite} />
      </WidgetShell>
    );
  }

  return (
    <WidgetShell className={className} label={`${serverName} Discord server`}>
      <header className="flex items-center gap-3.5">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[14px] border-2 border-neon-purple/50 bg-cyber-black text-neon-purple shadow-[0_0_22px_rgba(145,70,255,0.35)]">
          <DiscordIcon className="h-6 w-6" />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-xl font-extrabold italic tracking-tighter text-white uppercase [text-shadow:0_0_12px_rgba(188,19,254,0.55)]">
            {serverName}
          </h3>
          <div className="mt-1.5 flex items-center gap-2 text-[10px] font-extrabold uppercase tracking-[0.22em] text-zinc-500">
            <span className="relative flex h-2 w-2" aria-hidden="true">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-neon-green opacity-70" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-neon-green shadow-[0_0_8px_#39ff14]" />
            </span>
            <span>
              <span className="text-neon-green">{online}</span> Online
            </span>
          </div>
        </div>
      </header>

      {channels.length > 0 && (
        <section aria-label="Channels">
          <div className="mb-2 text-[10px] font-extrabold uppercase tracking-[0.22em] text-zinc-500">
            Channels
          </div>
          <ul className="flex flex-col gap-1.5">
            {channels.map((channel) => (
              <li
                key={channel.id}
                className="flex items-center gap-2.5 rounded-xl border border-neon-cyan/15 bg-neon-cyan/5 px-3 py-2.5 shadow-[inset_3px_0_0_#00f3ff]"
              >
                <span className="font-mono text-[15px] font-bold text-neon-cyan neon-glow-cyan" aria-hidden="true">
                  #
                </span>
                <span className="text-[13px] font-bold text-white">{channel.name}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-label="Online members">
        <div className="mb-2 flex items-center justify-between text-[10px] font-extrabold uppercase tracking-[0.22em] text-zinc-500">
          <span>Online</span>
          <span className="text-neon-cyan">{online}</span>
        </div>
        {members.length === 0 ? (
          <p className="px-1 text-xs font-medium text-zinc-500">No members are visible right now.</p>
        ) : (
          <ul className="flex max-h-56 flex-col gap-1 overflow-y-auto">
            {members.map((member) => (
              <li key={member.id} className="flex items-center gap-3 rounded-xl px-2 py-2">
                <MemberAvatar name={member.username} src={member.avatar_url} />
                <span className="min-w-0 truncate text-[13px] font-bold text-zinc-200">
                  {member.username}
                  {isBotName(member.username) && (
                    <span className="ml-2 rounded border border-neon-cyan/35 bg-neon-cyan/10 px-1.5 py-0.5 align-middle text-[8px] font-extrabold tracking-[0.14em] text-neon-cyan">
                      BOT
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <JoinButton href={invite} />
    </WidgetShell>
  );
}
