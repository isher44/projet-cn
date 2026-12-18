import { FsrsScheduler } from "./fsrs-scheduler";
import {
  clampReviewDurationMs,
  deriveTermStatusFromReview,
  formatIntervalLabel,
  isValidRating,
  MAX_REVIEW_DURATION_MS,
  normalizeCardState,
  type CardState,
  type IScheduler,
  type ReviewRating,
  type ScheduleOutput,
  type SchedulePreviewMap,
  type SchedulerCardState,
} from "./types";

export {
  clampReviewDurationMs,
  deriveTermStatusFromReview,
  formatIntervalLabel,
  isValidRating,
  MAX_REVIEW_DURATION_MS,
  normalizeCardState,
};
export type {
  CardState,
  IScheduler,
  ReviewRating,
  ScheduleOutput,
  SchedulePreviewMap,
  SchedulerCardState,
};

let defaultScheduler: IScheduler | null = null;

/**
 * Returns the active IScheduler singleton.
 * Swapping FSRS for RWKV-SRS in the future only requires changing this factory.
 */
export function getScheduler(): IScheduler {
  if (!defaultScheduler) {
    defaultScheduler = new FsrsScheduler({
      desiredRetention: 0.9,
      enableFuzz: false,
    });
  }
  return defaultScheduler;
}
