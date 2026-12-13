import React, { useEffect, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, ArrowDown, ArrowUp, CheckCircle, Plus, RotateCcw, Save, Trash2 } from 'lucide-react';
import { apiJson } from '../../lib/api';
import { DEFAULT_SERVER_RULES, MAX_RULE_LENGTH, MAX_SERVER_RULES } from '../../lib/serverRules';

// Staff (admin and moderator) editor for the /rules page. Saves go to PUT /api/admin/rules,
// which re-checks the role on the server and writes an audit-log entry.
const AdminContentPage: React.FC = () => {
  const queryClient = useQueryClient();
  const [rules, setRules] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);

  const { data, isLoading, error } = useQuery<{ rules: string[] }>({
    queryKey: ['public-rules'],
    queryFn: () => apiJson<{ rules: string[] }>('/api/rules')
  });

  useEffect(() => {
    if (data?.rules) setRules(data.rules);
  }, [data]);

  const saveMutation = useMutation({
    mutationFn: (next: string[]) => apiJson<{ success: boolean; rules: string[] }>('/api/admin/rules', { method: 'PUT', json: { rules: next } }),
    onSuccess: (result) => {
      setRules(result.rules);
      queryClient.invalidateQueries({ queryKey: ['public-rules'] });
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    }
  });

  const updateRule = (index: number, value: string) => setRules((prev) => prev.map((rule, i) => (i === index ? value : rule)));
  const removeRule = (index: number) => setRules((prev) => prev.filter((_, i) => i !== index));
  const moveRule = (index: number, delta: number) =>
    setRules((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });

  if (isLoading) return <div className="animate-pulse space-y-4">{[1, 2, 3].map((i) => <div key={i} className="h-16 bg-white/5 rounded-xl" />)}</div>;

  const filled = rules.filter((rule) => rule.trim().length > 0).length;

  return (
    <div className="space-y-10">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 lg:gap-6">
        <div className="min-w-0">
          <h1 className="text-3xl sm:text-4xl lg:text-5xl font-black text-white italic tracking-tighter uppercase leading-none mb-3 sm:mb-4 break-words">Site <span className="text-neon-cyan neon-glow-cyan">Content</span></h1>
          <p className="text-zinc-500 font-medium uppercase tracking-wide sm:tracking-widest text-[11px] sm:text-xs">Rules Page // Staff Editor</p>
        </div>
        <button
          onClick={() => saveMutation.mutate(rules)}
          disabled={saveMutation.isPending || filled === 0}
          className="cyber-button cyber-button-primary w-full lg:w-auto justify-center px-8 py-4 flex items-center gap-3 disabled:opacity-50 max-lg:min-h-11"
        >
          <Save className="w-5 h-5" />
          <span className="text-xs">{saveMutation.isPending ? 'Saving...' : 'Save Rules'}</span>
        </button>
      </div>

      {(error || saveMutation.error) && (
        <div className="flex items-center gap-3 p-4 bg-neon-pink/10 border border-neon-pink/30 rounded-xl">
          <AlertCircle className="w-5 h-5 text-neon-pink flex-shrink-0" />
          <p className="text-sm text-neon-pink">{((saveMutation.error || error) as Error).message}</p>
        </div>
      )}
      {saved && (
        <div className="flex items-center gap-3 p-4 bg-neon-cyan/10 border border-neon-cyan/30 rounded-xl">
          <CheckCircle className="w-5 h-5 text-neon-cyan flex-shrink-0" />
          <p className="text-sm text-neon-cyan">Rules saved. The /rules page now shows this list.</p>
        </div>
      )}

      <div className="cyber-card border-white/5 p-4 sm:p-8 space-y-4">
        <p className="text-[10px] text-zinc-500 uppercase tracking-widest">
          These are the numbered rules on the public Rules page. Keep them in step with the Discord #rules channel. Every save is written to the audit log.
        </p>
        {rules.map((rule, index) => (
          <div key={index} className="flex flex-col gap-2 sm:flex-row sm:items-start sm:gap-3">
            <span className="sm:mt-3 w-6 text-left sm:text-right text-xs font-mono text-neon-cyan">{index + 1}.</span>
            <textarea
              rows={2}
              maxLength={MAX_RULE_LENGTH}
              value={rule}
              onChange={(e) => updateRule(index, e.target.value)}
              aria-label={`Rule ${index + 1}`}
              className="w-full sm:flex-1 min-w-0 min-h-11 bg-cyber-black border border-white/10 rounded-xl px-4 py-3 text-sm text-white focus:border-neon-cyan/50 outline-none transition-all resize-y"
            />
            <div className="flex sm:flex-col gap-2">
              <button type="button" onClick={() => moveRule(index, -1)} disabled={index === 0} title="Move up" aria-label={`Move rule ${index + 1} up`} className="inline-flex max-lg:h-11 max-lg:w-11 items-center justify-center p-1.5 rounded-lg border border-white/10 text-zinc-500 hover:text-white disabled:opacity-30"><ArrowUp className="w-3.5 h-3.5" /></button>
              <button type="button" onClick={() => moveRule(index, 1)} disabled={index === rules.length - 1} title="Move down" aria-label={`Move rule ${index + 1} down`} className="inline-flex max-lg:h-11 max-lg:w-11 items-center justify-center p-1.5 rounded-lg border border-white/10 text-zinc-500 hover:text-white disabled:opacity-30"><ArrowDown className="w-3.5 h-3.5" /></button>
            </div>
            <button type="button" onClick={() => removeRule(index)} title="Remove rule" aria-label={`Remove rule ${index + 1}`} className="inline-flex max-lg:h-11 max-lg:w-11 items-center justify-center sm:mt-1 p-2 rounded-lg border border-white/10 text-zinc-500 hover:text-neon-pink hover:border-neon-pink/30"><Trash2 className="w-4 h-4" /></button>
          </div>
        ))}
        <div className="flex flex-wrap gap-3 pt-4 border-t border-white/5">
          <button
            type="button"
            onClick={() => setRules((prev) => [...prev, ''])}
            disabled={rules.length >= MAX_SERVER_RULES}
            className="flex max-lg:min-h-11 items-center gap-2 px-4 py-2 rounded-xl border border-white/10 text-[10px] font-black uppercase tracking-widest text-zinc-400 hover:text-white disabled:opacity-40"
          >
            <Plus className="w-4 h-4" /> Add rule
          </button>
          <button
            type="button"
            onClick={() => setRules([...DEFAULT_SERVER_RULES])}
            className="flex max-lg:min-h-11 items-center gap-2 px-4 py-2 rounded-xl border border-white/10 text-[10px] font-black uppercase tracking-widest text-zinc-400 hover:text-white"
            title="Loads the original rules into the editor. Nothing changes until you press Save Rules."
          >
            <RotateCcw className="w-4 h-4" /> Load original text
          </button>
        </div>
      </div>
    </div>
  );
};

export default AdminContentPage;
