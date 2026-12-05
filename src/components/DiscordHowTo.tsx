import React from 'react';
import { ExternalLink } from 'lucide-react';
import { DISCORD_INVITE } from '../lib/community.ts';

type Kind = 'lfg' | 'feedback' | 'bugs';

const COPY: Record<Kind, { summary: string; steps: string[]; cta: string }> = {
  lfg: {
    summary: 'Prefer Discord? You can also find a squad there.',
    steps: [
      'Join the Discord and pick the Gamer role.',
      'Post the game, platform, time and open slots in #lfg.',
      'Hop in the Squad (4) or Gaming voice channel once your group is ready.'
    ],
    cta: 'Join the Discord'
  },
  feedback: {
    summary: 'Prefer Discord? You can also share ideas there.',
    steps: [
      'Join the Discord server.',
      'Run /feedback with a title and description. The bot posts it in #feedback.'
    ],
    cta: 'Open the Discord'
  },
  bugs: {
    summary: 'Prefer Discord? You can also report bugs there.',
    steps: [
      'Join the Discord server.',
      'Run /bug with a short title and the steps to reproduce it.'
    ],
    cta: 'Open the Discord'
  }
};

/** Small secondary note kept from the old static pages. The site form is the main way now. */
const DiscordHowTo: React.FC<{ kind: Kind }> = ({ kind }) => {
  const copy = COPY[kind];
  return (
    <details data-testid="discord-how-to" className="cyber-card border-white/5 p-5 group">
      <summary className="cursor-pointer text-[10px] font-black uppercase tracking-widest text-zinc-500 hover:text-white transition-colors list-none flex items-center justify-between gap-4">
        <span>{copy.summary}</span>
        <span className="text-neon-purple group-open:rotate-45 transition-transform text-base leading-none">+</span>
      </summary>
      <div className="mt-4 space-y-4">
        <ol className="list-decimal pl-5 space-y-1 text-sm leading-6 text-zinc-400">
          {copy.steps.map((step) => <li key={step}>{step}</li>)}
        </ol>
        <a
          href={DISCORD_INVITE}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 rounded-xl border border-neon-purple/30 bg-neon-purple/10 px-4 py-2 text-[10px] font-black uppercase tracking-widest text-neon-purple hover:bg-neon-purple hover:text-cyber-black transition-colors"
        >
          {copy.cta} <ExternalLink className="w-3 h-3" />
        </a>
      </div>
    </details>
  );
};

export default DiscordHowTo;
