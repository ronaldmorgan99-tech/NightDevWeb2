import React, { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Users, Plus, Clock, Check, X, Trash2, Pencil, LogIn, AlertCircle } from 'lucide-react';
import { apiJson } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { formatSlots, formatTimeLeft } from '../lib/lfgDisplay';
import DiscordHowTo from '../components/DiscordHowTo';

interface LfgMember { user_id: number; name: string }
interface LfgPost {
  id: number;
  game: string;
  mode: string;
  slots: number;
  joined_count: number;
  is_full: boolean;
  discord_handle: string | null;
  note: string | null;
  author_id: number;
  author_name: string;
  created_at: string;
  edited_at: string | null;
  expires_at: string;
  members: LfgMember[];
  is_author: boolean;
  has_joined: boolean;
  can_remove: boolean;
}
interface LfgBoard {
  posts: LfgPost[];
  viewer: { signed_in: boolean; can_post: boolean; is_staff: boolean };
  options: { durations: number[]; max_slots: number; default_game: string };
}

const inputClass = 'w-full bg-cyber-black border border-white/10 rounded-xl px-4 py-3 text-sm text-white focus:border-neon-cyan/50 outline-none transition-all';
const labelClass = 'text-[10px] font-black uppercase tracking-widest text-zinc-500';
const errorMessage = (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong');

const SlotDots: React.FC<{ joined: number; slots: number }> = ({ joined, slots }) => (
  <div className="flex flex-wrap gap-1.5" aria-hidden="true">
    {Array.from({ length: slots }, (_, i) => (
      <span key={i} className={`w-3 h-3 rounded-full border ${i < joined ? 'bg-neon-cyan border-neon-cyan shadow-[0_0_8px_rgba(0,243,255,0.5)]' : 'border-white/20'}`} />
    ))}
  </div>
);

const LfgPage: React.FC = () => {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [now, setNow] = useState(() => Date.now());
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [form, setForm] = useState({ game: '', mode: '', slots: 3, discord_handle: '', note: '', duration_hours: 3 });
  const [editForm, setEditForm] = useState({ game: '', mode: '', slots: 1, discord_handle: '', note: '' });

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const { data: board, isLoading, isError } = useQuery<LfgBoard>({
    queryKey: ['lfg-board', user?.id ?? 'anon'],
    queryFn: () => apiJson<LfgBoard>('/api/lfg'),
    refetchInterval: 30_000
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['lfg-board'] });
  const onError = (err: unknown) => setNotice({ tone: 'error', text: errorMessage(err) });

  const createMutation = useMutation({
    mutationFn: () => apiJson('/api/lfg', {
      method: 'POST',
      json: { ...form, game: form.game.trim() || undefined, discord_handle: form.discord_handle.trim() || null, note: form.note.trim() || null }
    }),
    onSuccess: () => {
      setShowForm(false);
      setForm((prev) => ({ ...prev, mode: '', note: '' }));
      setNotice({ tone: 'ok', text: 'Your squad post is live.' });
      refresh();
    },
    onError
  });

  const joinMutation = useMutation({
    mutationFn: ({ id, leave }: { id: number; leave: boolean }) => apiJson(`/api/lfg/${id}/${leave ? 'leave' : 'join'}`, { method: 'POST' }),
    onSuccess: () => { setNotice(null); refresh(); },
    onError: (err) => { onError(err); refresh(); }
  });

  const closeMutation = useMutation({
    mutationFn: (id: number) => apiJson(`/api/lfg/${id}`, { method: 'PATCH', json: { status: 'closed' } }),
    onSuccess: () => { setNotice({ tone: 'ok', text: 'Post closed.' }); refresh(); },
    onError
  });

  const editMutation = useMutation({
    mutationFn: (id: number) => apiJson(`/api/lfg/${id}`, {
      method: 'PATCH',
      json: { ...editForm, discord_handle: editForm.discord_handle.trim() || null, note: editForm.note.trim() || null }
    }),
    onSuccess: () => { setEditingId(null); setNotice({ tone: 'ok', text: 'Post updated.' }); refresh(); },
    onError
  });

  const removeMutation = useMutation({
    mutationFn: ({ id, reason }: { id: number; reason: string }) => apiJson(`/api/lfg/${id}`, { method: 'DELETE', json: { reason } }),
    onSuccess: () => { setNotice({ tone: 'ok', text: 'Post removed and logged.' }); refresh(); },
    onError
  });

  const startEdit = (post: LfgPost) => {
    setEditingId(post.id);
    setEditForm({ game: post.game, mode: post.mode, slots: post.slots, discord_handle: post.discord_handle ?? '', note: post.note ?? '' });
  };

  const posts = board?.posts ?? [];
  const durations = board?.options.durations ?? [1, 3, 6];
  const maxSlots = board?.options.max_slots ?? 15;
  const defaultGame = board?.options.default_game ?? 'NightRespawn servers';
  const canPost = Boolean(user) && board?.viewer.can_post !== false;

  return (
    <div className="space-y-8 max-w-5xl mx-auto pb-20">
      <div className="flex flex-col md:flex-row md:justify-between md:items-end gap-6">
        <div>
          <p className="text-[10px] font-black uppercase tracking-[0.3em] text-neon-cyan mb-3">Squad // Looking For Group</p>
          <h1 className="text-5xl font-black text-white italic tracking-tighter uppercase leading-none mb-4">
            Find a <span className="text-neon-cyan neon-glow-cyan">Squad</span>
          </h1>
          <p className="text-zinc-500 font-medium uppercase tracking-widest text-xs">Post what you are playing. Posts expire on their own, so the board stays fresh.</p>
        </div>
        {user ? (
          canPost && (
            <button
              type="button"
              data-testid="lfg-new-post"
              onClick={() => setShowForm((open) => !open)}
              className="flex items-center gap-2 px-6 py-3 bg-neon-cyan text-cyber-black rounded-xl font-black uppercase tracking-widest text-xs hover:scale-105 active:scale-95 transition-all shadow-[0_0_20px_rgba(0,243,255,0.3)]"
            >
              <Plus className="w-4 h-4" /> {showForm ? 'Cancel' : 'New Squad Post'}
            </button>
          )
        ) : (
          <Link
            to="/login"
            data-testid="lfg-sign-in"
            className="flex items-center gap-2 px-6 py-3 bg-neon-cyan text-cyber-black rounded-xl font-black uppercase tracking-widest text-xs hover:scale-105 active:scale-95 transition-all shadow-[0_0_20px_rgba(0,243,255,0.3)]"
          >
            <LogIn className="w-4 h-4" /> Sign in to post or join
          </Link>
        )}
      </div>

      {notice && (
        <div role="status" className={`flex items-center gap-3 rounded-xl border p-4 text-xs font-bold ${notice.tone === 'ok' ? 'border-neon-green/30 bg-neon-green/10 text-neon-green' : 'border-red-500/30 bg-red-500/10 text-red-400'}`}>
          {notice.tone === 'ok' ? <Check className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
          <span className="flex-1">{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss"><X className="w-4 h-4" /></button>
        </div>
      )}

      {user && board?.viewer.can_post === false && (
        <p className="rounded-xl border border-amber-400/30 bg-amber-400/10 p-4 text-xs text-amber-200">Your account cannot post or join squads right now.</p>
      )}

      {showForm && canPost && (
        <form
          data-testid="lfg-form"
          onSubmit={(e) => { e.preventDefault(); setNotice(null); createMutation.mutate(); }}
          className="cyber-card border-neon-cyan/20 p-6 md:p-8 space-y-6"
        >
          <h2 className="text-xl font-black text-white uppercase italic tracking-tighter">New squad post</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="space-y-2">
              <label className={labelClass} htmlFor="lfg-game">Game</label>
              <input id="lfg-game" className={inputClass} maxLength={60} placeholder={defaultGame} value={form.game} onChange={(e) => setForm({ ...form, game: e.target.value })} />
              <p className="text-[10px] text-zinc-600">Leave blank for {defaultGame}.</p>
            </div>
            <div className="space-y-2">
              <label className={labelClass} htmlFor="lfg-mode">Mode or activity</label>
              <input id="lfg-mode" required minLength={2} maxLength={60} className={inputClass} placeholder="Night raid, base build, casual..." value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value })} />
            </div>
            <div className="space-y-2">
              <label className={labelClass} htmlFor="lfg-slots">Slots needed</label>
              <input id="lfg-slots" type="number" required min={1} max={maxSlots} className={inputClass} value={form.slots} onChange={(e) => setForm({ ...form, slots: Number(e.target.value) })} />
            </div>
            <div className="space-y-2">
              <label className={labelClass} htmlFor="lfg-discord">Discord handle (optional)</label>
              <input id="lfg-discord" maxLength={40} className={inputClass} placeholder="yourname" value={form.discord_handle} onChange={(e) => setForm({ ...form, discord_handle: e.target.value })} />
              <p className="text-[10px] text-zinc-600">Only signed-in members can see it.</p>
            </div>
          </div>
          <div className="space-y-2">
            <label className={labelClass} htmlFor="lfg-note">Short note (optional)</label>
            <textarea id="lfg-note" rows={3} maxLength={280} className={`${inputClass} resize-y`} placeholder="Mics on, bring a vehicle, new players welcome..." value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
            <p className="text-[10px] text-zinc-600 text-right">{form.note.length}/280</p>
          </div>
          <fieldset className="space-y-2">
            <legend className={labelClass}>Post stays up for</legend>
            <div className="flex gap-3">
              {durations.map((hours) => (
                <label key={hours} className={`cursor-pointer px-5 py-3 rounded-xl border text-xs font-black uppercase tracking-widest transition-all ${form.duration_hours === hours ? 'border-neon-cyan/50 bg-neon-cyan/10 text-neon-cyan' : 'border-white/10 text-zinc-500 hover:text-white'}`}>
                  <input type="radio" name="duration" className="sr-only" checked={form.duration_hours === hours} onChange={() => setForm({ ...form, duration_hours: hours })} />
                  {hours} {hours === 1 ? 'hour' : 'hours'}
                </label>
              ))}
            </div>
          </fieldset>
          <button
            type="submit"
            disabled={createMutation.isPending}
            className="px-8 py-3 bg-neon-cyan text-cyber-black rounded-xl font-black uppercase tracking-widest text-xs disabled:opacity-50"
          >
            {createMutation.isPending ? 'Posting...' : 'Post to the board'}
          </button>
        </form>
      )}

      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 animate-pulse">{[1, 2].map((i) => <div key={i} className="h-56 bg-white/5 rounded-2xl" />)}</div>
      ) : isError ? (
        <div className="cyber-card border-red-500/20 p-10 text-center text-sm text-zinc-400">The board could not be loaded. Try again in a moment.</div>
      ) : posts.length === 0 ? (
        <div data-testid="lfg-empty" className="cyber-card border-white/5 p-14 text-center">
          <Users className="w-14 h-14 text-neon-cyan/20 mx-auto mb-5" />
          <h2 className="text-2xl font-black text-white uppercase italic tracking-tighter">No squads are looking for players</h2>
          <p className="text-sm text-zinc-500 mt-2 max-w-md mx-auto">The board is quiet right now. Start a squad and others can join you in a few clicks. Posts clear themselves after 1, 3 or 6 hours.</p>
          {user ? (
            canPost && !showForm && (
              <button type="button" onClick={() => setShowForm(true)} className="mt-6 px-6 py-3 bg-neon-cyan text-cyber-black rounded-xl font-black uppercase tracking-widest text-xs">Start a squad</button>
            )
          ) : (
            <Link to="/login" className="inline-block mt-6 px-6 py-3 bg-neon-cyan text-cyber-black rounded-xl font-black uppercase tracking-widest text-xs">Sign in to start one</Link>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6" data-testid="lfg-board">
          {posts.map((post) => (
            <article key={post.id} data-testid="lfg-post" className={`cyber-card p-6 space-y-4 ${post.is_full ? 'border-white/5 opacity-90' : 'border-neon-cyan/20'}`}>
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-[10px] font-black uppercase tracking-widest text-zinc-500 break-words">{post.game}</p>
                  <h2 className="text-xl font-black text-white uppercase italic tracking-tighter break-words">{post.mode}</h2>
                </div>
                {post.is_full ? (
                  <span data-testid="lfg-full" className="shrink-0 px-2 py-1 rounded border border-amber-400/40 bg-amber-400/10 text-[9px] font-black uppercase tracking-widest text-amber-300">Full</span>
                ) : (
                  <span className="shrink-0 px-2 py-1 rounded border border-neon-green/30 bg-neon-green/10 text-[9px] font-black uppercase tracking-widest text-neon-green">Open</span>
                )}
              </div>

              <div className="space-y-2">
                <SlotDots joined={post.joined_count} slots={post.slots} />
                <p className="text-[11px] font-black uppercase tracking-widest text-zinc-400" data-testid="lfg-slots">{formatSlots(post.joined_count, post.slots)}</p>
              </div>

              {post.note && <p className="text-sm leading-6 text-zinc-400 whitespace-pre-wrap break-words">{post.note}</p>}

              <div className="text-[11px] text-zinc-500 space-y-1">
                <p>Hosted by <span className="text-white font-bold">{post.author_name}</span>{post.edited_at ? ' · edited' : ''}</p>
                {post.members.length > 0 && <p>Joined: <span className="text-zinc-300">{post.members.map((m) => m.name).join(', ')}</span></p>}
                {post.discord_handle ? (
                  <p>Discord: <span className="font-mono text-neon-purple">{post.discord_handle}</span></p>
                ) : !user ? (
                  <p className="text-zinc-600">Sign in to see the host's Discord handle.</p>
                ) : null}
                <p className="flex items-center gap-1.5 text-zinc-400"><Clock className="w-3 h-3" /> {formatTimeLeft(post.expires_at, now)}</p>
              </div>

              {editingId === post.id ? (
                <form
                  onSubmit={(e) => { e.preventDefault(); setNotice(null); editMutation.mutate(post.id); }}
                  className="space-y-3 border-t border-white/5 pt-4"
                >
                  <input aria-label="Game" className={inputClass} maxLength={60} value={editForm.game} onChange={(e) => setEditForm({ ...editForm, game: e.target.value })} />
                  <input aria-label="Mode or activity" className={inputClass} required minLength={2} maxLength={60} value={editForm.mode} onChange={(e) => setEditForm({ ...editForm, mode: e.target.value })} />
                  <div className="grid grid-cols-2 gap-3">
                    <input aria-label="Slots needed" type="number" min={Math.max(1, post.joined_count)} max={maxSlots} className={inputClass} value={editForm.slots} onChange={(e) => setEditForm({ ...editForm, slots: Number(e.target.value) })} />
                    <input aria-label="Discord handle" className={inputClass} maxLength={40} placeholder="Discord handle" value={editForm.discord_handle} onChange={(e) => setEditForm({ ...editForm, discord_handle: e.target.value })} />
                  </div>
                  <textarea aria-label="Note" rows={2} maxLength={280} className={`${inputClass} resize-y`} value={editForm.note} onChange={(e) => setEditForm({ ...editForm, note: e.target.value })} />
                  <div className="flex gap-3">
                    <button type="submit" disabled={editMutation.isPending} className="px-5 py-2 bg-neon-cyan text-cyber-black rounded-lg text-[10px] font-black uppercase tracking-widest disabled:opacity-50">Save</button>
                    <button type="button" onClick={() => setEditingId(null)} className="px-5 py-2 border border-white/10 rounded-lg text-[10px] font-black uppercase tracking-widest text-zinc-400 hover:text-white">Cancel</button>
                  </div>
                </form>
              ) : (
                <div className="flex flex-wrap gap-3 border-t border-white/5 pt-4">
                  {!post.is_author && user && canPost && (
                    post.has_joined ? (
                      <button type="button" data-testid="lfg-leave" disabled={joinMutation.isPending} onClick={() => joinMutation.mutate({ id: post.id, leave: true })} className="px-5 py-2 border border-white/10 rounded-lg text-[10px] font-black uppercase tracking-widest text-zinc-300 hover:text-white hover:border-red-500/40 disabled:opacity-50">Leave squad</button>
                    ) : (
                      <button type="button" data-testid="lfg-join" disabled={post.is_full || joinMutation.isPending} onClick={() => joinMutation.mutate({ id: post.id, leave: false })} className="px-5 py-2 bg-neon-cyan text-cyber-black rounded-lg text-[10px] font-black uppercase tracking-widest disabled:opacity-40 disabled:cursor-not-allowed">{post.is_full ? 'Squad full' : 'Join squad'}</button>
                    )
                  )}
                  {!user && (
                    <Link to="/login" className="px-5 py-2 border border-neon-cyan/30 rounded-lg text-[10px] font-black uppercase tracking-widest text-neon-cyan">Sign in to join</Link>
                  )}
                  {post.is_author && (
                    <>
                      <button type="button" onClick={() => startEdit(post)} className="flex items-center gap-2 px-4 py-2 border border-white/10 rounded-lg text-[10px] font-black uppercase tracking-widest text-zinc-300 hover:text-white"><Pencil className="w-3 h-3" /> Edit</button>
                      <button type="button" disabled={closeMutation.isPending} onClick={() => { if (window.confirm('Close this post? It will leave the board.')) closeMutation.mutate(post.id); }} className="flex items-center gap-2 px-4 py-2 border border-white/10 rounded-lg text-[10px] font-black uppercase tracking-widest text-zinc-300 hover:text-white"><X className="w-3 h-3" /> Close</button>
                    </>
                  )}
                  {post.can_remove && (
                    <button
                      type="button"
                      data-testid="lfg-remove"
                      disabled={removeMutation.isPending}
                      onClick={() => {
                        const reason = window.prompt('Remove this post? Add a short reason for the audit log (optional).');
                        if (reason !== null) removeMutation.mutate({ id: post.id, reason });
                      }}
                      className="flex items-center gap-2 px-4 py-2 border border-red-500/30 rounded-lg text-[10px] font-black uppercase tracking-widest text-red-400 hover:bg-red-500/10"
                    >
                      <Trash2 className="w-3 h-3" /> Remove
                    </button>
                  )}
                </div>
              )}
            </article>
          ))}
        </div>
      )}

      <DiscordHowTo kind="lfg" />
    </div>
  );
};

export default LfgPage;
