import React from 'react';
import { Link, useLocation } from 'react-router';
import { Users, Lightbulb, Bug, Terminal, ExternalLink, LifeBuoy, ShieldCheck } from 'lucide-react';
import { BOT_COMMANDS, DISCORD_INVITE } from '../lib/community.ts';

type Step = { title: string; text: string };

type PageContent = {
  eyebrow: string;
  title: string;
  icon: React.ComponentType<{ className?: string }>;
  intro: string;
  steps?: Step[];
  /** Short honest note about what is and is not live yet. */
  status?: string;
  showCommands?: boolean;
  links: { label: string; to: string }[];
  discordCta?: string;
};

const PAGES: Record<string, PageContent> = {
  '/lfg': {
    eyebrow: 'Squad // Looking For Group',
    title: 'Find a Squad',
    icon: Users,
    intro: 'Looking for people to play with? The NightRespawn Discord has a dedicated #lfg channel and Squad voice channels for teaming up.',
    steps: [
      { title: 'Join the Discord', text: 'Accept the invite and read the rules, then pick your roles (Gamer is the one for game nights and LFG calls).' },
      { title: 'Post in #lfg', text: 'Say the game, platform, time and how many open slots you have.' },
      { title: 'Hop in a Squad voice channel', text: 'Use the Squad (4) voice channel or Gaming once your group is ready.' }
    ],
    status: 'Coming soon: an /lfg command that posts a squad card with a "Join squad" button. Until then, post in #lfg by hand.',
    links: [
      { label: 'Server rules', to: '/rules' },
      { label: 'Bot commands', to: '/commands' }
    ],
    discordCta: 'Join the Discord'
  },
  '/feedback': {
    eyebrow: 'Feedback // Ideas',
    title: 'Share Feedback',
    icon: Lightbulb,
    intro: 'Have an idea for the site, the bot or the Discord server? Tell us in the Discord #feedback channel.',
    steps: [
      { title: 'Join the Discord', text: 'You need to be in the server to post in #feedback.' },
      { title: 'Run /feedback', text: 'Enter a title and a description. The bot posts it as a clean embed in #feedback.' },
      { title: 'Not on Discord?', text: 'Open a ticket from the Support page instead (sign-in required).' }
    ],
    status: 'Coming soon: vote buttons on #feedback posts so members can back the ideas they like.',
    links: [
      { label: 'Support', to: '/support' },
      { label: 'Report a bug', to: '/bugs' }
    ],
    discordCta: 'Open the Discord'
  },
  '/bugs': {
    eyebrow: 'Bug Reports // QA',
    title: 'Report a Bug',
    icon: Bug,
    intro: 'Found something broken on the site, the bot or in the server? Report it so it can be fixed.',
    steps: [
      { title: 'Join the Discord', text: 'You need to be in the server to post in #bug-reports.' },
      { title: 'Run /bug', text: 'Give a short title and the steps to reproduce it. Include your device and browser if it is a site bug.' },
      { title: 'Prefer private?', text: 'Open a ticket from the Support page (sign-in required).' }
    ],
    status: 'Coming soon: status buttons on #bug-reports posts to show whether a bug is open, being investigated or fixed.',
    links: [
      { label: 'Support', to: '/support' },
      { label: 'Share feedback', to: '/feedback' }
    ],
    discordCta: 'Open the Discord'
  },
  '/commands': {
    eyebrow: 'Bot // Commands',
    title: 'NightRespawn Bot Commands',
    icon: Terminal,
    intro: 'What the NightRespawn Discord bot can do today and what is planned. Commands marked "Coming soon" are not available yet.',
    showCommands: true,
    links: [
      { label: 'Discord page', to: '/discord' },
      { label: 'Rules', to: '/rules' }
    ],
    discordCta: 'Join the Discord'
  }
};

export default function CommunityPage() {
  const { pathname } = useLocation();
  const content = PAGES[pathname] ?? PAGES['/commands'];
  const Icon = content.icon;

  return (
    <div className="max-w-3xl mx-auto pb-20 space-y-8">
      <section className="cyber-card p-8 md:p-12 border-neon-cyan/20">
        <div className="flex items-start gap-5">
          <div className="w-14 h-14 rounded-2xl bg-cyber-black border border-neon-cyan/30 flex items-center justify-center shrink-0">
            <Icon className="w-7 h-7 text-neon-cyan" />
          </div>
          <div className="space-y-6 min-w-0">
            <p className="text-[10px] font-black uppercase tracking-[0.3em] text-neon-cyan">{content.eyebrow}</p>
            <h1 className="text-4xl md:text-5xl font-black italic uppercase tracking-tighter text-white">{content.title}</h1>
            <p className="text-sm leading-7 text-zinc-400">{content.intro}</p>

            {content.steps && (
              <ol className="space-y-4">
                {content.steps.map((step, i) => (
                  <li key={step.title} className="flex gap-4">
                    <span className="w-7 h-7 shrink-0 rounded-lg border border-neon-cyan/30 bg-neon-cyan/10 text-neon-cyan text-xs font-black flex items-center justify-center">{i + 1}</span>
                    <div>
                      <h2 className="text-sm font-black uppercase tracking-widest text-white">{step.title}</h2>
                      <p className="text-sm leading-6 text-zinc-400">{step.text}</p>
                    </div>
                  </li>
                ))}
              </ol>
            )}

            {content.showCommands && (
              <ul className="space-y-3">
                {BOT_COMMANDS.map((cmd) => (
                  <li key={cmd.command} className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
                    <div className="flex flex-wrap items-center gap-3">
                      <code className="text-sm font-bold text-neon-cyan">{cmd.command}</code>
                      <span
                        className={`text-[9px] font-black uppercase tracking-widest px-2 py-0.5 rounded border ${
                          cmd.status === 'live'
                            ? 'text-green-400 border-green-400/30 bg-green-400/10'
                            : 'text-amber-400 border-amber-400/30 bg-amber-400/10'
                        }`}
                      >
                        {cmd.status === 'live' ? 'Live' : 'Coming soon'}
                      </span>
                      <span className="text-[10px] font-bold uppercase tracking-widest text-zinc-600">{cmd.where}</span>
                    </div>
                    <p className="mt-2 text-sm text-zinc-400">{cmd.description}</p>
                  </li>
                ))}
              </ul>
            )}

            {content.status && (
              <p className="rounded-xl border border-amber-400/30 bg-amber-400/10 p-4 text-xs leading-6 text-amber-200">{content.status}</p>
            )}

            <div className="flex flex-wrap gap-3">
              {content.discordCta && (
                <a
                  href={DISCORD_INVITE}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 rounded-xl border border-neon-purple/30 bg-neon-purple/10 px-5 py-3 text-xs font-black uppercase tracking-widest text-neon-purple hover:bg-neon-purple hover:text-cyber-black transition-colors"
                >
                  {content.discordCta}
                  <ExternalLink className="w-4 h-4" />
                </a>
              )}
              {content.links.map((link) => (
                <Link
                  key={link.to}
                  to={link.to}
                  className="inline-flex items-center gap-2 rounded-xl border border-neon-cyan/30 bg-neon-cyan/10 px-5 py-3 text-xs font-black uppercase tracking-widest text-neon-cyan hover:bg-neon-cyan hover:text-cyber-black transition-colors"
                >
                  {link.to === '/rules' ? <ShieldCheck className="w-4 h-4" /> : <LifeBuoy className="w-4 h-4" />}
                  {link.label}
                </Link>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
