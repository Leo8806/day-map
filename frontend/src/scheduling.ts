import { ApiError, type DiscoveryEvent } from './api';

export function hasTimeOverlap(event: DiscoveryEvent | undefined): boolean {
  return event?.conflicts.warnings.some(w => w.type === 'time_overlap') ?? false;
}

// Only the structured overlap response permits an override, not arbitrary 409s.
export function isOverlapError(error: unknown): boolean {
  if (!(error instanceof ApiError) || error.status !== 409) return false;
  const detail = (error.data as { detail?: { warnings?: { type?: string }[] } } | null)?.detail;
  return Array.isArray(detail?.warnings) && detail.warnings.some(w => w.type === 'time_overlap');
}
