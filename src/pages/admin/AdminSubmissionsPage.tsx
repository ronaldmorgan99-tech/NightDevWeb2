import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatDistanceToNow } from 'date-fns';
import { Inbox, Bug, Lightbulb, ExternalLink, Check, AlertCircle } from 'lucide-react';
import { apiJson } from '../../lib/api';
import { parseDbTimestamp } from '../../lib/lfgDisplay';
import { STATUS_LABELS, STATUS_ORDER, FEEDBACK_CATEGORY_OPTIONS, isStatusKey, type SubmissionStatusKey } from '../../lib/submissionsDisplay';
import SubmissionStatusBadge from '../../components/SubmissionStatusBadge';

interface QueueItem {
  id: number;
  kind: 'feedback' | 'bug';
  category: string | null;
  title: string;
  message: string | null;
  steps: string | null;
  expected: string | null;
  actual: string | null;
  page_url: string | null;
  status: string;
  staff_note: string | null;
  author_name: string;
  reviewer_name: string | null;
  created_at: string;
}
interface QueueResponse { items: QueueItem[]; counts: Record<string, number>; total: number }

const fieldClass = 'w-full min-h-11 bg-cyber-black border border-white/10 rounded-xl px-4 py-3 text-sm text-white focus:border-neon-cyan/50 outline-none transition-all';
const chip = (active: boolean) =>
  `inline-flex items-center max-lg:min-h-11 px-4 py-2 rounded-lg text-[10px] font-black uppercase tracking-widest border transition-all ${active ? 'bg-neon-cyan/10 text-neon-cyan border-neon-cyan/30' : 'text-zinc-500 border-white/10 hover:text-white'}`;

const SubmissionCard: React.FC<{ item: QueueItem }> = ({ item }) => {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<string>(item.status);
  const [note, setNote] = useState(item.staff_note ?? '');
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: () => apiJson(`/api/admin/submissions/${item.id}`, { method: 'PATCH', json: { status, staff_note: note.trim() || null } }),
    onSuccess: () => {
      setSaved(true);
      setError(null);
      setTimeout(() => setSaved(false), 2500);
      queryClient.invalidateQueries({ queryKey: ['admin-submissions'] });
    },
    onError: (err) => setError(err instanceof Error ? err.message : 'Could not save')
  });

  const dirty = status !== item.status || (note.trim() || null) !== (item.staff_note ?? null);
  const categoryLabel = FEEDBACK_CATEGORY_OPTIONS.find((o) => o.value === item.category)?.label;

  return (
    <article data-testid="submission-card" className="cyber-card border-white/5 p-4 sm:p-6 space-y-5 min-w-0">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-3">
            <span className="flex items-center gap-1.5 text-[9px] font-black uppercase tracking-widest text-zinc-400">
              {item.kind === 'bug' ? <Bug className="w-3 h-3 text-red-400" /> : <Lightbulb className="w-3 h-3 text-neon-cyan" />}
              {item.kind === 'bug' ? 'Bug' : `Feedback${categoryLabel ? ` · ${categoryLabel}` : ''}`}
            </span>
            <SubmissionStatusBadge status={item.status} />
          </div>
          <h3 className="text-lg font-black text-white uppercase italic tracking-tight break-words">{item.title}</h3>
          <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-600">
            #{item.id} · from {item.author_name} · {formatDistanceToNow(parseDbTimestamp(item.created_at), { addSuffix: true })}
            {item.reviewer_name ? ` · last handled by ${item.reviewer_name}` : ''}
          </p>
        </div>
      </div>

      {item.kind === 'feedback' ? (
        <p className="text-sm leading-6 text-zinc-300 whitespace-pre-wrap break-words">{item.message}</p>
      ) : (
        <dl className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
          {[['Steps', item.steps], ['Expected', item.expected], ['Actual', item.actual]].map(([label, value]) => (
            <div key={label as string} className="rounded-xl bg-white/[0.03] border border-white/5 p-4">
              <dt className="text-[9px] font-black uppercase tracking-widest text-zinc-500 mb-2">{label}</dt>
              <dd className="text-zinc-300 whitespace-pre-wrap break-words leading-6">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {item.page_url && (
        <a href={item.page_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 text-[11px] text-neon-cyan hover:underline break-all">
          {item.page_url} <ExternalLink className="w-3 h-3 shrink-0" />
        </a>
      )}

      <div className="grid grid-cols-1 md:grid-cols-[200px_1fr] gap-4 border-t border-white/5 pt-5">
        <label className="space-y-2">
          <span className="text-[10px] font-black uppercase tracking-widest text-zinc-500">Status</span>
          <select aria-label={`Status for #${item.id}`} className={fieldClass} value={status} onChange={(e) => setStatus(e.target.value)}>
            {STATUS_ORDER.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
          </select>
        </label>
        <label className="space-y-2">
          <span className="text-[10px] font-black uppercase tracking-widest text-zinc-500">Staff note (internal, members never see it)</span>
          <textarea aria-label={`Staff note for #${item.id}`} rows={2} maxLength={1000} className={`${fieldClass} resize-y`} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add context for the team..." />
        </label>
      </div>
      <div className="flex items-center gap-4">
        <button type="button" disabled={!dirty || save.isPending} onClick={() => save.mutate()} className="max-lg:min-h-11 px-6 py-2 bg-neon-cyan text-cyber-black rounded-lg text-[10px] font-black uppercase tracking-widest disabled:opacity-40 disabled:cursor-not-allowed">
          {save.isPending ? 'Saving...' : 'Save'}
        </button>
        {saved && <span role="status" className="flex items-center gap-1.5 text-[11px] font-bold text-neon-green"><Check className="w-3 h-3" /> Saved and logged</span>}
        {error && <span role="alert" className="flex items-center gap-1.5 text-[11px] font-bold text-red-400"><AlertCircle className="w-3 h-3" /> {error}</span>}
      </div>
    </article>
  );
};

const AdminSubmissionsPage: React.FC = () => {
  const [kind, setKind] = useState<'all' | 'feedback' | 'bug'>('all');
  const [status, setStatus] = useState<'all' | SubmissionStatusKey>('all');

  const params = new URLSearchParams();
  if (kind !== 'all') params.set('kind', kind);
  if (status !== 'all') params.set('status', status);
  const query = params.toString();

  const { data, isLoading, isError } = useQuery<QueueResponse>({
    queryKey: ['admin-submissions', kind, status],
    queryFn: () => apiJson<QueueResponse>(`/api/admin/submissions${query ? `?${query}` : ''}`)
  });
  const items = data?.items ?? [];
  const counts = data?.counts ?? {};

  return (
    <div className="space-y-10">
      <div>
        <h1 className="text-3xl sm:text-4xl lg:text-5xl font-black text-white italic tracking-tighter uppercase leading-none mb-3 sm:mb-4 break-words">Reports <span className="text-neon-cyan neon-glow-cyan">&amp; Ideas</span></h1>
        <p className="text-zinc-500 font-medium uppercase tracking-wide sm:tracking-widest text-[11px] sm:text-xs">Member feedback and bug reports // Status changes are audit-logged</p>
      </div>

      <div className="space-y-4">
        <div className="flex flex-wrap gap-3" role="group" aria-label="Filter by type">
          {([['all', 'All'], ['feedback', 'Feedback'], ['bug', 'Bugs']] as const).map(([value, label]) => (
            <button key={value} type="button" onClick={() => setKind(value)} className={chip(kind === value)} aria-pressed={kind === value}>{label}</button>
          ))}
        </div>
        <div className="flex flex-wrap gap-3" role="group" aria-label="Filter by status">
          <button type="button" onClick={() => setStatus('all')} className={chip(status === 'all')} aria-pressed={status === 'all'}>All statuses</button>
          {STATUS_ORDER.map((s) => (
            <button key={s} type="button" onClick={() => setStatus(s)} className={chip(status === s)} aria-pressed={status === s}>
              {STATUS_LABELS[s]} <span className="text-zinc-600 ml-1">{counts[s] ?? 0}</span>
            </button>
          ))}
        </div>
      </div>

      {isLoading ? (
        <div className="animate-pulse space-y-4">{[1, 2, 3].map((i) => <div key={i} className="h-40 bg-white/5 rounded-2xl" />)}</div>
      ) : isError ? (
        <div className="cyber-card border-red-500/20 p-10 text-center text-sm text-zinc-400">The queue could not be loaded.</div>
      ) : items.length === 0 ? (
        <div data-testid="submissions-empty" className="cyber-card border-white/5 p-14 text-center">
          <Inbox className="w-14 h-14 text-neon-cyan/20 mx-auto mb-5" />
          <h2 className="text-2xl font-black text-white uppercase italic tracking-tighter">{(data?.total ?? 0) === 0 ? 'Nothing in the queue yet' : 'Nothing matches these filters'}</h2>
          <p className="text-sm text-zinc-500 mt-2">{(data?.total ?? 0) === 0 ? 'Feedback and bug reports from members will show up here.' : 'Try another type or status.'}</p>
        </div>
      ) : (
        <div className="space-y-5">
          {items.map((item) => <SubmissionCard key={`${item.id}-${item.status}-${item.staff_note ?? ''}`} item={item} />)}
        </div>
      )}
    </div>
  );
};

export default AdminSubmissionsPage;
