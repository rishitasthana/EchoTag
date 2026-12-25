/** Response shapes, mirrored from backend/app/api/v1/schemas.py. Only fields the app uses. */

export interface User {
  user_id: string;
  email: string;
  name: string;
}

export interface UploadResponse {
  job_id: string;
  message: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isUser(value: unknown): value is User {
  return (
    isRecord(value) &&
    typeof value.user_id === 'string' &&
    typeof value.email === 'string' &&
    typeof value.name === 'string'
  );
}

export function isUploadResponse(value: unknown): value is UploadResponse {
  return isRecord(value) && typeof value.job_id === 'string' && typeof value.message === 'string';
}
