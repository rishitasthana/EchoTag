import { useState } from 'react';

import type { ApiCredentials } from '@/api/client';
import { getRedactedDetails } from '@/api/jobs';
import type { JobDetails } from '@/api/types';

/** What every tab needs: the recording, and a way to show a change without loading everything again. */
export interface Recording {
  credentials: ApiCredentials;
  jobId: string;
  title: string;
  details: JobDetails;
  update: (change: Partial<JobDetails>) => void;
  isRedacted: boolean;
  isOwner: boolean;
  /**
   * False for people who may only view it, and while personal details are hidden: saving then would
   * overwrite the real text.
   */
  canEdit: boolean;
  setRedacted: (redacted: boolean) => Promise<void>;
}

export function useRecording(
  credentials: ApiCredentials,
  jobId: string,
  fallbackTitle: string,
  initial: JobDetails,
): Recording {
  const [original, setOriginal] = useState(initial);
  const [redacted, setRedactedDetails] = useState<JobDetails | null>(null);
  const details = redacted ?? original;
  const role = original.access_role ?? 'owner';

  return {
    credentials,
    jobId,
    details,
    title: details.title || fallbackTitle,
    update: (change) => setOriginal((current) => ({ ...current, ...change })),
    isRedacted: redacted !== null,
    isOwner: role === 'owner',
    canEdit: redacted === null && role !== 'viewer',
    setRedacted: async (isRedacted) => setRedactedDetails(isRedacted ? await getRedactedDetails(credentials, jobId) : null),
  };
}
