import React from 'react';
import { Link, useLocation } from 'react-router';
import { ShieldCheck, Lock, FileText, LifeBuoy } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { SERVER_RULES, DISCORD_INVITE } from '../lib/community.ts';
import { apiJson } from '../lib/api';

type InfoContent = {
  title: string;
  eyebrow: string;
  icon: React.ComponentType<{ className?: string }>;
  body: string[];
  /** Optional numbered list rendered after the body paragraphs. */
  list?: { heading: string; items: string[] };
  /** Optional secondary external link. */
  externalCta?: { label: string; href: string };
  cta?: { label: string; to: string };
};

const INFO_CONTENT: Record<string, InfoContent> = {
  '/rules': {
    title: 'Community Rules',
    eyebrow: 'Protocol // Conduct',
    icon: ShieldCheck,
    body: [
      'Respect other members, moderators, and staff across forums, DMs, Discord, and game servers.',
      'Keep posts and messages relevant to the channel or forum topic, and do not spam, harass, impersonate, or share malicious links.',
      'Report problems through support instead of escalating conflicts in public threads.'
    ],
    list: { heading: 'Discord server rules', items: SERVER_RULES },
    externalCta: { label: 'Join the Discord', href: DISCORD_INVITE },
    cta: { label: 'Open Support', to: '/support' }
  },
  '/privacy': {
    title: 'Privacy Policy',
    eyebrow: 'Data // Privacy',
    icon: Lock,
    body: [
      'NightRespawn uses account, profile, message, and support-ticket data to operate the community platform and keep members connected.',
      'Do not post secrets, passwords, payment details, or private personal information in public areas or direct messages.',
      'Use account settings and support if you need help updating or removing information tied to your account.'
    ],
    cta: { label: 'Account Settings', to: '/settings' }
  },
  '/terms': {
    title: 'Terms of Service',
    eyebrow: 'Access // Terms',
    icon: FileText,
    body: [
      'By using NightRespawn, you agree to follow the community rules and any server-specific instructions from staff.',
      'Content that breaks platform rules may be moderated, removed, or escalated to account restrictions.',
      'Services, servers, and integrations may change over time as the community platform evolves.'
    ],
    cta: { label: 'View Rules', to: '/rules' }
  }
};

export default function InfoPage() {
  const location = useLocation();
  const content = INFO_CONTENT[location.pathname] ?? INFO_CONTENT['/rules'];
  const Icon = content.icon;

  // The rules list is edited by staff in Admin > Content. Show the built-in text until the stored list loads.
  const isRules = location.pathname === '/rules' || !INFO_CONTENT[location.pathname];
  const { data: storedRules } = useQuery<{ rules: string[] }>({
    queryKey: ['public-rules'],
    queryFn: () => apiJson<{ rules: string[] }>('/api/rules'),
    enabled: isRules,
    staleTime: 60_000
  });
  const listItems = isRules && storedRules?.rules?.length ? storedRules.rules : content.list?.items ?? [];

  return (
    <div className="max-w-3xl mx-auto pb-20 space-y-8">
      <section className="cyber-card p-8 md:p-12 border-neon-cyan/20">
        <div className="flex items-start gap-5">
          <div className="w-14 h-14 rounded-2xl bg-cyber-black border border-neon-cyan/30 flex items-center justify-center shrink-0">
            <Icon className="w-7 h-7 text-neon-cyan" />
          </div>
          <div className="space-y-4">
            <p className="text-[10px] font-black uppercase tracking-[0.3em] text-neon-cyan">{content.eyebrow}</p>
            <h1 className="text-4xl md:text-5xl font-black italic uppercase tracking-tighter text-white">{content.title}</h1>
            <div className="space-y-4 text-sm leading-7 text-zinc-400">
              {content.body.map((paragraph) => (
                <p key={paragraph}>{paragraph}</p>
              ))}
            </div>
            {content.list && (
              <div className="space-y-3">
                <h2 className="text-xs font-black uppercase tracking-widest text-neon-cyan">{content.list.heading}</h2>
                <ol className="list-decimal pl-5 space-y-2 text-sm leading-7 text-zinc-400 marker:text-neon-cyan">
                  {listItems.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ol>
              </div>
            )}
            <div className="flex flex-wrap gap-3">
            {content.externalCta && (
              <a href={content.externalCta.href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 rounded-xl border border-neon-purple/30 bg-neon-purple/10 px-5 py-3 text-xs font-black uppercase tracking-widest text-neon-purple hover:bg-neon-purple hover:text-cyber-black transition-colors">
                {content.externalCta.label}
              </a>
            )}
            {content.cta && (
              <Link to={content.cta.to} className="inline-flex items-center gap-2 rounded-xl border border-neon-cyan/30 bg-neon-cyan/10 px-5 py-3 text-xs font-black uppercase tracking-widest text-neon-cyan hover:bg-neon-cyan hover:text-cyber-black transition-colors">
                <LifeBuoy className="w-4 h-4" />
                {content.cta.label}
              </Link>
            )}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
