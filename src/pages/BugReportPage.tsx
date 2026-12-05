import React, { useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Bug, Check, LogIn, AlertCircle } from 'lucide-react';
import { apiJson } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import DiscordHowTo from '../components/DiscordHowTo';
import MySubmissions from '../components/MySubmissions';

const inputClass = 'w-full bg-cyber-black border border-white/10 rounded-xl px-4 py-3 text-sm text-white focus:border-neon-cyan/50 outline-none transition-all';
const labelClass = 'text-[10px] font-black uppercase tracking-widest text-zinc-500';
const EMPTY = { title: '', steps: '', expected: '', actual: '', page_url: '' };

const BugReportPage: React.FC = () => {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [form, setForm] = useState(EMPTY);
  const [sentId, setSentId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const set = (key: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm({ ...form, [key]: e.target.value });

  const submit = useMutation({
    mutationFn: () => apiJson<{ id: number }>('/api/bugs', { method: 'POST', json: { ...form, page_url: form.page_url.trim() || null } }),
    onSuccess: (data) => {
      setSentId(data.id);
      setForm(EMPTY);
      setError(null);
      queryClient.invalidateQueries({ queryKey: ['my-submissions', 'bug'] });
    },
    onError: (err) => setError(err instanceof Error ? err.message : 'Could not send your bug report')
  });

  return (
    <div className="space-y-8 max-w-3xl mx-auto pb-20">
      <div>
        <p className="text-[10px] font-black uppercase tracking-[0.3em] text-neon-cyan mb-3">Bug Reports // QA</p>
        <h1 className="text-5xl font-black text-white italic tracking-tighter uppercase leading-none mb-4">
          Report a <span className="text-neon-cyan neon-glow-cyan">Bug</span>
        </h1>
        <p className="text-zinc-500 font-medium uppercase tracking-widest text-xs">Found something broken? Tell us how to reproduce it and follow the fix.</p>
      </div>

      {user ? (
        <>
          {sentId !== null && (
            <div role="status" data-testid="bug-sent" className="flex items-start gap-3 rounded-xl border border-neon-green/30 bg-neon-green/10 p-4 text-xs text-neon-green">
              <Check className="w-4 h-4 shrink-0 mt-0.5" />
              <p>Thanks! Your bug report (#{sentId}) was received. You can follow its status below.</p>
            </div>
          )}
          <form
            data-testid="bug-form"
            onSubmit={(e) => { e.preventDefault(); setSentId(null); setError(null); submit.mutate(); }}
            className="cyber-card border-neon-cyan/20 p-6 md:p-8 space-y-6"
          >
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 rounded-2xl bg-cyber-black border border-neon-cyan/30 flex items-center justify-center"><Bug className="w-6 h-6 text-neon-cyan" /></div>
              <h2 className="text-xl font-black text-white uppercase italic tracking-tighter">What went wrong?</h2>
            </div>
            <div className="space-y-2">
              <label className={labelClass} htmlFor="bug-title">Title</label>
              <input id="bug-title" required minLength={4} maxLength={120} className={inputClass} placeholder="Short summary, e.g. Thread page goes blank" value={form.title} onChange={set('title')} />
            </div>
            <div className="space-y-2">
              <label className={labelClass} htmlFor="bug-steps">Steps to reproduce</label>
              <textarea id="bug-steps" required minLength={5} maxLength={2000} rows={4} className={`${inputClass} resize-y`} placeholder={'1. Open a thread\n2. Click Edit'} value={form.steps} onChange={set('steps')} />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="space-y-2">
                <label className={labelClass} htmlFor="bug-expected">Expected result</label>
                <textarea id="bug-expected" required minLength={5} maxLength={2000} rows={3} className={`${inputClass} resize-y`} placeholder="What should have happened" value={form.expected} onChange={set('expected')} />
              </div>
              <div className="space-y-2">
                <label className={labelClass} htmlFor="bug-actual">Actual result</label>
                <textarea id="bug-actual" required minLength={5} maxLength={2000} rows={3} className={`${inputClass} resize-y`} placeholder="What happened instead" value={form.actual} onChange={set('actual')} />
              </div>
            </div>
            <div className="space-y-2">
              <label className={labelClass} htmlFor="bug-url">Page URL (optional)</label>
              <input id="bug-url" type="url" maxLength={500} className={inputClass} placeholder="https://night-dev-web2.vercel.app/#/..." value={form.page_url} onChange={set('page_url')} />
            </div>
            {error && (
              <p role="alert" className="flex items-center gap-2 text-xs font-bold text-red-400"><AlertCircle className="w-4 h-4 shrink-0" /> {error}</p>
            )}
            <button type="submit" disabled={submit.isPending} className="px-8 py-3 bg-neon-cyan text-cyber-black rounded-xl font-black uppercase tracking-widest text-xs disabled:opacity-50">
              {submit.isPending ? 'Sending...' : 'Send bug report'}
            </button>
          </form>
          <MySubmissions kind="bug" />
        </>
      ) : (
        <div data-testid="bug-signed-out" className="cyber-card border-white/5 p-12 text-center">
          <Bug className="w-12 h-12 text-neon-cyan/20 mx-auto mb-5" />
          <h2 className="text-2xl font-black text-white uppercase italic tracking-tighter">Sign in to report a bug</h2>
          <p className="text-sm text-zinc-500 mt-2 max-w-md mx-auto">A free account lets you send reports and follow their status as they get fixed.</p>
          <Link to="/login" className="inline-flex items-center gap-2 mt-6 px-6 py-3 bg-neon-cyan text-cyber-black rounded-xl font-black uppercase tracking-widest text-xs"><LogIn className="w-4 h-4" /> Sign in</Link>
        </div>
      )}

      <div className="flex flex-wrap gap-3 text-[10px] font-black uppercase tracking-widest">
        <Link to="/feedback" className="text-neon-cyan hover:underline">Have an idea? Share feedback</Link>
        <span className="text-zinc-700">·</span>
        <Link to="/support" className="text-neon-cyan hover:underline">Prefer private? Open a ticket</Link>
      </div>

      <DiscordHowTo kind="bugs" />
    </div>
  );
};

export default BugReportPage;
