/** Statuses set by backend/app/worker/tasks.py, in the order they happen. */
export const STAGES = [
  { status: 'queued', label: 'Queued', caption: 'Waiting for the server to start on this recording.' },
  { status: 'transcribing', label: 'Transcribing', caption: 'Turning speech into text. This is usually the longest step.' },
  { status: 'segmenting', label: 'Finding chapters', caption: 'Looking for changes of topic.' },
  { status: 'summarizing', label: 'Writing summaries', caption: 'Giving each chapter a title and summary.' },
] as const;

export function isFinished(status: string): boolean {
  return status === 'done' || status === 'failed';
}

export function stageIndex(status: string): number {
  return STAGES.findIndex((stage) => stage.status === status);
}

export function statusLabel(status: string): string {
  if (status === 'done') return 'Ready';
  if (status === 'failed') return 'Failed';
  return STAGES[stageIndex(status)]?.label ?? readable(status);
}

/** The worker's internal stage names, recorded in `failed_stage`. Others are shown as they are. */
const FAILED_STAGE_LABELS: Record<string, string> = {
  initialization: 'while starting',
  normalization: 'while preparing the audio',
  transcription: 'while transcribing',
  segmentation: 'while finding chapters',
  summarization: 'while writing summaries',
  worker_interrupted: 'because the server restarted',
};

export function failureTitle(failedStage: string | null): string {
  if (!failedStage) return 'Processing failed';
  return `Processing failed ${FAILED_STAGE_LABELS[failedStage] ?? `at: ${readable(failedStage)}`}`;
}

/** "audio_analysis" → "Audio analysis" */
function readable(value: string): string {
  const words = value.replace(/_/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
