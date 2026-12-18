import {
  dateChrono,
  defineScheduler,
  Rating,
  schedulerDesiredRetentionMiddleware,
  schedulerFuzzingMiddleware,
  schedulerLearningStepsMiddleware,
  schedulerMaximumIntervalMiddleware,
  schedulerMonotonicIntervalMiddleware,
  schedulerScheduledDaysMiddleware,
  schedulerStatsMiddleware,
  State,
  type Grade,
  type ScheduleStatus,
} from "ts-fsrs";
import { FSRS7Model, migrateFSRS7Parameters } from "ts-fsrs/models/fsrs-7";
import {
  CardState,
  IScheduler,
  normalizeCardState,
  ReviewRating,
  ScheduleOutput,
  SchedulePreviewMap,
  SchedulerCardState,
} from "./types";

const MS_PER_DAY = 86_400_000;

const fsrs7Definition = defineScheduler({
  model: FSRS7Model,
  chrono: dateChrono,
})
  .use(schedulerDesiredRetentionMiddleware)
  .use(schedulerFuzzingMiddleware)
  .use(schedulerStatsMiddleware)
  .use(schedulerScheduledDaysMiddleware)
  .use(schedulerLearningStepsMiddleware)
  .use(schedulerMaximumIntervalMiddleware)
  .use(schedulerMonotonicIntervalMiddleware);

type Fsrs7Engine = ReturnType<typeof fsrs7Definition.create>;

function toScheduleStatus(state: CardState): ScheduleStatus {
  switch (state) {
    case 0:
      return "new";
    case 1:
    case 3:
      return "learning";
    case 2:
      return "review";
  }
}

function toFsrsState(state: CardState): State {
  switch (state) {
    case 0:
      return State.New;
    case 1:
      return State.Learning;
    case 2:
      return State.Review;
    case 3:
      return State.Relearning;
  }
}

function toFsrsGrade(rating: ReviewRating): Grade {
  switch (rating) {
    case 1:
      return Rating.Again;
    case 2:
      return Rating.Hard;
    case 3:
      return Rating.Good;
    case 4:
      return Rating.Easy;
  }
}

function computeElapsedDays(lastReviewMs: number | undefined, nowMs: number): number {
  if (lastReviewMs === undefined) return 0;
  const diff = (nowMs - lastReviewMs) / MS_PER_DAY;
  return diff > 0 ? Math.round(diff * 10_000) / 10_000 : 0;
}

export interface FsrsSchedulerOptions {
  desiredRetention?: number;
  enableFuzz?: boolean;
  maximumInterval?: number;
}

/**
 * Native dual-trace FSRS-7 implementation of IScheduler backed by ts-fsrs v6.
 * Synchronous and runtime-agnostic (runs in both Convex V8 and browser).
 */
export class FsrsScheduler implements IScheduler {
  readonly name = "fsrs-7";
  private readonly engine: Fsrs7Engine;

  constructor(options: FsrsSchedulerOptions = {}) {
    this.engine = fsrs7Definition.create({
      config: {
        fractionalDays: true,
        weights: migrateFSRS7Parameters(),
        enableShortTerm: true,
        desiredRetention: options.desiredRetention ?? 0.9,
        learningSteps: ["1m", "10m"],
        relearningSteps: ["10m"],
        graduatingInterval: 1,
        allowModelOverride: true,
        enableFuzz: options.enableFuzz ?? false,
        maximumInterval: options.maximumInterval ?? 36500,
        clearStatsOnForget: true,
      },
    });
  }

  createNewCard(nowMs: number = Date.now()): SchedulerCardState {
    const created = this.engine.newCard({
      now: new Date(nowMs),
      cardId: "new-card",
    });

    return {
      schedulerName: this.name,
      due: created.dueAt.getTime(),
      stability: created.stability,
      stabilityFast: created.stabilityFast,
      difficulty: created.difficulty,
      elapsedDays: 0,
      scheduledDays: created.scheduledDays,
      reps: created.reps,
      lapses: created.lapses,
      state: normalizeCardState(created.state),
      lastReview: undefined,
      learningStep: created.learningStep,
    };
  }

  private toEngineCard(card: SchedulerCardState, cardId: string) {
    const state = normalizeCardState(card.state);
    return {
      cardId,
      dueAt: new Date(card.due),
      lastReviewAt:
        card.lastReview !== undefined ? new Date(card.lastReview) : null,
      stability: card.stability,
      stabilityFast: card.stabilityFast ?? card.stability,
      difficulty: card.difficulty,
      scheduledDays: card.scheduledDays,
      reps: card.reps,
      lapses: card.lapses,
      state: toFsrsState(state),
      scheduleStatus: toScheduleStatus(state),
      learningStep: card.learningStep ?? 0,
    };
  }

  private fromEngineResult(
    previous: SchedulerCardState,
    engineNext: ReturnType<Fsrs7Engine["review"]>["card"],
    nowMs: number
  ): ScheduleOutput {
    const nextDueMs = engineNext.dueAt.getTime();
    const stateBefore = normalizeCardState(previous.state);
    const elapsedDays = computeElapsedDays(previous.lastReview, nowMs);

    return {
      nextCard: {
        schedulerName: this.name,
        due: nextDueMs,
        stability: engineNext.stability,
        stabilityFast: engineNext.stabilityFast,
        difficulty: engineNext.difficulty,
        elapsedDays,
        scheduledDays: engineNext.scheduledDays,
        reps: engineNext.reps,
        lapses: engineNext.lapses,
        state: normalizeCardState(engineNext.state),
        lastReview: engineNext.lastReviewAt
          ? engineNext.lastReviewAt.getTime()
          : nowMs,
        learningStep: engineNext.learningStep,
      },
      scheduledDaysBefore: previous.scheduledDays,
      stateBefore,
      intervalMs: Math.max(0, nextDueMs - nowMs),
    };
  }

  schedule(
    card: SchedulerCardState,
    rating: ReviewRating,
    nowMs: number = Date.now(),
    cardId: string = "card"
  ): ScheduleOutput {
    const result = this.engine.review({
      card: this.toEngineCard(card, cardId),
      now: new Date(nowMs),
      grade: toFsrsGrade(rating),
    });

    return this.fromEngineResult(card, result.card, nowMs);
  }

  preview(
    card: SchedulerCardState,
    nowMs: number = Date.now(),
    cardId: string = "card"
  ): SchedulePreviewMap {
    const previewIter = this.engine.preview({
      card: this.toEngineCard(card, cardId),
      now: new Date(nowMs),
    });

    const map = {} as SchedulePreviewMap;
    for (const item of previewIter) {
      const rating = item.grade as ReviewRating;
      map[rating] = this.fromEngineResult(card, item.card, nowMs);
    }

    return map;
  }
}
