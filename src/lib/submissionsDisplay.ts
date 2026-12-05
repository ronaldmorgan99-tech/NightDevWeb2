// Labels and colours for member feedback / bug statuses. Frontend only.

export type SubmissionStatusKey = 'new' | 'reviewing' | 'planned' | 'fixed' | 'closed';

export const STATUS_ORDER: SubmissionStatusKey[] = ['new', 'reviewing', 'planned', 'fixed', 'closed'];

export const STATUS_LABELS: Record<SubmissionStatusKey, string> = {
  new: 'New',
  reviewing: 'Reviewing',
  planned: 'Planned',
  fixed: 'Fixed',
  closed: 'Closed'
};

export const STATUS_HINTS: Record<SubmissionStatusKey, string> = {
  new: 'Received. Waiting for the team to look at it.',
  reviewing: 'The team is looking into it.',
  planned: 'Accepted and on the to-do list.',
  fixed: 'Done. Thanks for helping!',
  closed: 'Closed without further action.'
};

export const STATUS_STYLES: Record<SubmissionStatusKey, string> = {
  new: 'text-neon-cyan bg-neon-cyan/10 border-neon-cyan/30',
  reviewing: 'text-amber-300 bg-amber-300/10 border-amber-300/30',
  planned: 'text-neon-purple bg-neon-purple/10 border-neon-purple/30',
  fixed: 'text-neon-green bg-neon-green/10 border-neon-green/30',
  closed: 'text-zinc-500 bg-white/5 border-white/10'
};

export const FEEDBACK_CATEGORY_OPTIONS = [
  { value: 'site', label: 'Website' },
  { value: 'servers', label: 'Game servers' },
  { value: 'discord', label: 'Discord / bot' },
  { value: 'store', label: 'Store' },
  { value: 'other', label: 'Something else' }
];

export const isStatusKey = (value: unknown): value is SubmissionStatusKey =>
  typeof value === 'string' && (STATUS_ORDER as string[]).includes(value);
