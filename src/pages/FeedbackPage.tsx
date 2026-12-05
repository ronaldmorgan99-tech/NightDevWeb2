import React, { useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Lightbulb, Check, LogIn, AlertCircle } from 'lucide-react';
import { apiJson } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { FEEDBACK_CATEGORY_OPTIONS } from '../lib/submissionsDisplay';
import DiscordHowTo from '../components/DiscordHowTo';
import MySubmissions from '../components/MySubmissions';

const inputClass = 'w-full bg-cyber-black border border-white/10 rounded-xl px-4 py-3 text-sm text-white focus:border-neon-cyan/50 outline-none transition-all';
const labelClass = 'text-[10px] font-black uppercase tracking-widest text-zinc-500';
const MAX_MESSAGE = 2000;

const FeedbackPage: React.FC = () => {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [category, setCategory] = useState('site');
  const [message, setMessage] = useState('');
  const [sentId, setSentId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const submit = useMutation({
    mutationFn: () => apiJson<{ id: number }>('/api/feedback', { method: 'POST', json: { category, message } }),
    onSuccess: (data) => {
      setSentId(data.id);
      setMessage('');
      setError(null);
      queryClient.invalidateQueries({ queryKey: ['my-submissions', 'feedback'] });
    },
    onError: (err) => setError(err instanceof Error ? err.message : 'Could not send your feedback')
  });

  return (
    <div className="space-y-8 max-w-3xl mx-auto pb-20">
      <div>
        <p className="text-[10px] font-black uppercase tracking-[0.3em] text-neon-cyan mb-3">Feedback // Ideas</p>
        <h1 className="text-5xl font-black text-white italic tracking-tighter uppercase leading-none mb-4">
          Share <span className="text-neon-cyan neon-glow-cyan">Feedback</span>
        </h1>
        <p className="text-zinc-500 font-medium uppercase tracking-widest text-xs">Ideas for the site, servers or Discord. The team reads every one and updates the status.</p>
      </div>

      {user ? (
        <>
          {sentId !== null && (
            <div role="status" data-testid="feedback-sent" className="flex items-start gap-3 rounded-xl border border-neon-green/30 bg-neon-green/10 p-4 text-xs text-neon-green">
              <Check className="w-4 h-4 shrink-0 mt-0.5" />
              <p>Thanks! Your feedback (#{sentId}) was received. You can follow its status below.</p>
            </div>
          )}
          <form
            data-testid="feedback-form"
            onSubmit={(e) => { e.preventDefault(); setSentId(null); setError(null); submit.mutate(); }}
            className="cyber-card border-neon-cyan/20 p-6 md:p-8 space-y-6"
          >
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 rounded-2xl bg-cyber-black border border-neon-cyan/30 flex items-center justify-center"><Lightbulb className="w-6 h-6 text-neon-cyan" /></div>
              <h2 className="text-xl font-black text-white uppercase italic tracking-tighter">What is on your mind?</h2>
            </div>
            <div className="space-y-2">
              <label className={labelClass} htmlFor="feedback-category">Category</label>
              <select id="feedback-category" className={inputClass} value={category} onChange={(e) => setCategory(e.target.value)}>
                {FEEDBACK_CATEGORY_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </div>
            <div className="space-y-2">
              <label className={labelClass} htmlFor="feedback-message">Your message</label>
              <textarea id="feedback-message" required minLength={10} maxLength={MAX_MESSAGE} rows={6} className={`${inputClass} resize-y`} placeholder="Describe your idea or suggestion..." value={message} onChange={(e) => setMessage(e.target.value)} />
              <p className="text-[10px] text-zinc-600 text-right">{message.length}/{MAX_MESSAGE}</p>
            </div>
            {error && (
              <p role="alert" className="flex items-center gap-2 text-xs font-bold text-red-400"><AlertCircle className="w-4 h-4 shrink-0" /> {error}</p>
            )}
            <button type="submit" disabled={submit.isPending} className="px-8 py-3 bg-neon-cyan text-cyber-black rounded-xl font-black uppercase tracking-widest text-xs disabled:opacity-50">
              {submit.isPending ? 'Sending...' : 'Send feedback'}
            </button>
          </form>
          <MySubmissions kind="feedback" />
        </>
      ) : (
        <div data-testid="feedback-signed-out" className="cyber-card border-white/5 p-12 text-center">
          <Lightbulb className="w-12 h-12 text-neon-cyan/20 mx-auto mb-5" />
          <h2 className="text-2xl font-black text-white uppercase italic tracking-tighter">Sign in to share feedback</h2>
          <p className="text-sm text-zinc-500 mt-2 max-w-md mx-auto">A free account lets you send ideas and follow what happens to them.</p>
          <Link to="/login" className="inline-flex items-center gap-2 mt-6 px-6 py-3 bg-neon-cyan text-cyber-black rounded-xl font-black uppercase tracking-widest text-xs"><LogIn className="w-4 h-4" /> Sign in</Link>
        </div>
      )}

      <div className="flex flex-wrap gap-3 text-[10px] font-black uppercase tracking-widest">
        <Link to="/bugs" className="text-neon-cyan hover:underline">Found a bug? Report it</Link>
        <span className="text-zinc-700">·</span>
        <Link to="/support" className="text-neon-cyan hover:underline">Need private help? Open a ticket</Link>
      </div>

      <DiscordHowTo kind="feedback" />
    </div>
  );
};

export default FeedbackPage;
