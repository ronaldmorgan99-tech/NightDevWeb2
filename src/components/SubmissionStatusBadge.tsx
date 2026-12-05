import React from 'react';
import { STATUS_LABELS, STATUS_STYLES, isStatusKey } from '../lib/submissionsDisplay';

const SubmissionStatusBadge: React.FC<{ status: string }> = ({ status }) => {
  const key = isStatusKey(status) ? status : 'new';
  return (
    <span
      data-testid="submission-status"
      className={`inline-block px-2 py-0.5 rounded border text-[9px] font-black uppercase tracking-widest ${STATUS_STYLES[key]}`}
    >
      {STATUS_LABELS[key]}
    </span>
  );
};

export default SubmissionStatusBadge;
