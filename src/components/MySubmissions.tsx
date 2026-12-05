import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { formatDistanceToNow } from 'date-fns';
import { Inbox } from 'lucide-react';
import { apiJson } from '../lib/api';
import { parseDbTimestamp } from '../lib/lfgDisplay';
import { STATUS_HINTS, isStatusKey } from '../lib/submissionsDisplay';
import SubmissionStatusBadge from './SubmissionStatusBadge';

export interface MemberSubmission {
  id: number;
  kind: 'feedback' | 'bug';
  category: string | null;
  title: string;
  message: string | null;
  steps: string | null;
  page_url: string | null;
  status: string;
  created_at: string;
}

/** The signed-in member's own submissions with their status. Never shows staff notes. */
const MySubmissions: React.FC<{ kind: 'feedback' | 'bug' }> = ({ kind }) => {
  const { data, isLoading, isError } = useQuery<{ items: MemberSubmission[] }>({
    queryKey: ['my-submissions', kind],
    queryFn: () => apiJson<{ items: MemberSubmission[] }>(`/api/submissions/mine?kind=${kind}`)
  });
  const items = data?.items ?? [];
  const noun = kind === 'bug' ? 'bug reports' : 'feedback';

  return (
    <section data-testid="my-submissions" className="space-y-4">
      <h2 className="text-[10px] font-black uppercase tracking-[0.3em] text-neon-cyan">Your {noun}</h2>
      {isLoading ? (
        <div className="animate-pulse space-y-3">{[1, 2].map((i) => <div key={i} className="h-20 bg-white/5 rounded-xl" />)}</div>
      ) : isError ? (
        <p className="text-sm text-zinc-500">Could not load your {noun} right now.</p>
      ) : items.length === 0 ? (
        <div data-testid="my-submissions-empty" className="cyber-card border-white/5 p-10 text-center">
          <Inbox className="w-10 h-10 text-neon-cyan/20 mx-auto mb-4" />
          <h3 className="text-lg font-black text-white uppercase italic tracking-tight">Nothing sent yet</h3>
          <p className="text-sm text-zinc-500 mt-1">
            {kind === 'bug' ? 'Bug reports you send show up here with their status.' : 'Ideas you send show up here with their status.'}
          </p>
        </div>
      ) : (
        <ul className="space-y-3">
          {items.map((item) => (
            <li key={item.id} className="cyber-card border-white/5 p-5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-sm font-black text-white uppercase tracking-tight break-words min-w-0">{item.title}</h3>
                <SubmissionStatusBadge status={item.status} />
              </div>
              <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-600">
                #{item.id} · sent {formatDistanceToNow(parseDbTimestamp(item.created_at), { addSuffix: true })}
                {isStatusKey(item.status) ? ` · ${STATUS_HINTS[item.status]}` : ''}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};

export default MySubmissions;
