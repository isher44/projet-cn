/**
 * Future-proof SRS scheduler contract.
 * UI modules and Convex mutations MUST interact with scheduling exclusively
 * through IScheduler (never importing ts-fsrs directly), so an alternative
 * neural scheduler (e.g. RWKV-SRS) can be swapped in transparently later.
 */

export type ReviewRating = 1 | 2 | 3 | 4; // 1: Again, 2: Hard, 3: Good, 4: Easy

export type CardState = 0 | 1 | 2 | 3; // 0: New, 1: Learning, 2: Review, 3: Relearning

export interface SchedulerCardState {
  schedulerName: string;
  /** Next due timestamp in epoch milliseconds */
  due: number;
  stability: number;
  /** FSRS-7 fast memory trace stability (optional for backward compatibility) */
  stabilityFast?: number;
  difficulty: number;
  elapsedDays: number;
  scheduledDays: number;
  reps: number;
  lapses: number;
  state: CardState;
  lastReview?: number;
  /** Optional intra-day (re)learning step index */
  learningStep?: number;
}

export interface ScheduleOutput {
  nextCard: SchedulerCardState;
  scheduledDaysBefore: number;
  stateBefore: CardState;
  /** Exact millisecond delta from review time to next due time */
  intervalMs: number;
}

export type SchedulePreviewMap = Record<ReviewRating, ScheduleOutput>;

export interface IScheduler {
  readonly name: string;
  createNewCard(nowMs?: number): SchedulerCardState;
  schedule(
    card: SchedulerCardState,
    rating: ReviewRating,
    nowMs?: number,
    cardId?: string
  ): ScheduleOutput;
  preview(
    card: SchedulerCardState,
    nowMs?: number,
    cardId?: string
  ): SchedulePreviewMap;
}

export const MAX_REVIEW_DURATION_MS = 60_000;

export function clampReviewDurationMs(durationMs: number): number {
  if (!Number.isFinite(durationMs) || durationMs < 0) return 0;
  return Math.min(MAX_REVIEW_DURATION_MS, Math.round(durationMs));
}

export function isValidRating(value: number): value is ReviewRating {
  return value === 1 || value === 2 || value === 3 || value === 4;
}

export function normalizeCardState(value: number): CardState {
  if (value === 0 || value === 1 || value === 2 || value === 3) {
    return value;
  }
  return 0;
}

/**
 * Derive updated vocabulary term status (-1, 0..5) from an SRS review outcome.
 * Ignored words (-1) are never altered automatically.
 */
export function deriveTermStatusFromReview(
  currentStatus: number,
  nextCard: SchedulerCardState,
  rating: ReviewRating
): number {
  if (currentStatus === -1) return -1;

  if (rating === 1) {
    // Lapse or forgotten: bring back into early learning
    return currentStatus >= 3 ? Math.max(1, currentStatus - 2) : 1;
  }

  // Mature card -> Known (5)
  if (
    nextCard.state === 2 &&
    (nextCard.scheduledDays >= 21 ||
      (nextCard.stability >= 21 && nextCard.reps >= 3))
  ) {
    return 5;
  }

  // Graduated review progression: 2..4 based on scheduled interval
  if (nextCard.state === 2) {
    if (nextCard.scheduledDays >= 10) return Math.max(currentStatus, 4);
    if (nextCard.scheduledDays >= 4) return Math.max(currentStatus, 3);
    return Math.max(currentStatus, 2);
  }

  // Still in intra-day learning / relearning
  return Math.max(1, Math.min(currentStatus || 1, 2));
}

/**
 * Format a review interval delta in French for SRS rating buttons.
 */
export function formatIntervalLabel(intervalMs: number): string {
  const safeMs = Math.max(0, intervalMs);
  const minutes = Math.round(safeMs / 60_000);
  if (minutes < 1) return "< 1 min";
  if (minutes < 60) return `${minutes} min`;

  const hours = Math.round(safeMs / 3_600_000);
  if (hours < 24) return `${hours} h`;

  const days = Math.round(safeMs / 86_400_000);
  if (days < 30) return `${days} j`;

  if (days < 365) {
    const months = Math.round((days / 30) * 10) / 10;
    return `${months} mois`;
  }

  const years = Math.round((days / 365) * 10) / 10;
  return `${years} an${years >= 2 ? "s" : ""}`;
}
