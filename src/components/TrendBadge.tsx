import React from 'react';
import { TrendingUp } from 'lucide-react';
import { formatTrend, type Trend } from '../lib/adminTrends';

interface TrendBadgeProps {
  trend?: Trend | null;
  /** When true, an increase is bad news (for example new reports), so it is shown in pink. */
  higherIsWorse?: boolean;
  windowDays?: number;
  label?: string;
}

/** Real period-over-period badge. Renders nothing when there is no previous period to compare against. */
const TrendBadge: React.FC<TrendBadgeProps> = ({ trend, higherIsWorse = false, windowDays = 7, label }) => {
  const text = formatTrend(trend);
  if (!trend || text === null) return null;
  const up = (trend.change_pct ?? 0) >= 0;
  const good = higherIsWorse ? !up : up;
  return (
    <div
      className={`flex items-center gap-1 text-[10px] font-black uppercase tracking-widest ${good ? 'text-neon-green' : 'text-neon-pink'}`}
      title={`${label ? `${label}: ` : ''}last ${windowDays} days (${trend.current}) vs previous ${windowDays} days (${trend.previous})`}
    >
      {text}
      <TrendingUp className={`w-4 h-4 ${up ? '' : 'rotate-180'}`} />
    </div>
  );
};

export default TrendBadge;
