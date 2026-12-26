import { request, type ApiCredentials } from './client';
import { array, number, nullable, object, string, type Infer } from './schema';

const isMonitoring = object({
  totals: object({
    runs: number,
    done: number,
    failed: number,
    running: number,
    success_rate: nullable(number),
    median_seconds: nullable(number),
    speed: nullable(number),
  }),
  stages: array(object({ stage: string, median_seconds: number, share: number })),
  failures: array(object({ job_id: string, title: nullable(string), stage: nullable(string), at: string })),
  active: array(object({ job_id: string, title: nullable(string), status: string, progress: nullable(number) })),
  /** Only administrators get this. */
  server: nullable(object({ uptime_seconds: number, checks: array(object({ name: string, status: string, detail: string })) })),
});
export type Monitoring = Infer<typeof isMonitoring>;

export function getMonitoring(credentials: ApiCredentials, days: number, signal?: AbortSignal): Promise<Monitoring> {
  return request(credentials, `/monitoring?days=${days}`, { isValid: isMonitoring, signal });
}
