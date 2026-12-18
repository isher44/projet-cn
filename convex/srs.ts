import { mutation, query } from "./_generated/server";
import { ConvexError, v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import { cardModeValidator, sourceTypeValidator } from "./schema";
import {
  clampReviewDurationMs,
  deriveTermStatusFromReview,
  getScheduler,
  isValidRating,
  normalizeCardState,
  type SchedulerCardState,
} from "../src/core/scheduler";

const DEFAULT_DAILY_NEW_CARDS_LIMIT = 12;
const LEARNING_AHEAD_WINDOW_MS = 15 * 60_000;

function getStartOfUtcDayMs(nowMs: number): number {
  const d = new Date(nowMs);
  d.setUTCHours(0, 0, 0, 0);
  return d.getTime();
}

function toSchedulerCardState(card: {
  schedulerName: string;
  due: number;
  stability: number;
  stabilityFast?: number;
  difficulty: number;
  elapsedDays: number;
  scheduledDays: number;
  reps: number;
  lapses: number;
  state: number;
  lastReview?: number;
  learningStep?: number;
}): SchedulerCardState {
  return {
    schedulerName: card.schedulerName,
    due: card.due,
    stability: card.stability,
    stabilityFast: card.stabilityFast ?? card.stability,
    difficulty: card.difficulty,
    elapsedDays: card.elapsedDays,
    scheduledDays: card.scheduledDays,
    reps: card.reps,
    lapses: card.lapses,
    state: normalizeCardState(card.state),
    lastReview: card.lastReview,
    learningStep: card.learningStep ?? 0,
  };
}

/**
 * Lightweight badge & summary query for navigation and SRS header.
 */
export const getQueueSummary = query({
  args: {
    nowMs: v.optional(v.number()),
    dayStartMs: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) {
      return {
        dueNowCount: 0,
        dueReviewCount: 0,
        dueLearningCount: 0,
        newAvailableToday: 0,
        reviewedTodayCount: 0,
        totalCards: 0,
        dailyNewCardsLimit: DEFAULT_DAILY_NEW_CARDS_LIMIT,
      };
    }

    const now = args.nowMs ?? Date.now();
    const dayStart = args.dayStartMs ?? getStartOfUtcDayMs(now);

    const [settings, allCards, todayLogs] = await Promise.all([
      ctx.db
        .query("userSettings")
        .withIndex("by_user", (q) => q.eq("userId", userId))
        .unique(),
      ctx.db
        .query("cards")
        .withIndex("by_user_due", (q) => q.eq("userId", userId))
        .collect(),
      ctx.db
        .query("reviewLogs")
        .withIndex("by_user_reviewedAt", (q) =>
          q.eq("userId", userId).gte("reviewedAt", dayStart)
        )
        .collect(),
    ]);

    const dailyNewCardsLimit =
      settings?.dailyNewCardsLimit ?? DEFAULT_DAILY_NEW_CARDS_LIMIT;

    let newIntroducedToday = 0;
    for (const log of todayLogs) {
      if (log.stateBefore === 0) newIntroducedToday++;
    }
    const remainingNewAllowance = Math.max(
      0,
      dailyNewCardsLimit - newIntroducedToday
    );

    let dueLearningCount = 0;
    let dueReviewCount = 0;
    let totalNewCards = 0;

    for (const card of allCards) {
      if (card.state === 0) {
        totalNewCards++;
      } else if (card.state === 1 || card.state === 3) {
        if (card.due <= now + LEARNING_AHEAD_WINDOW_MS) {
          dueLearningCount++;
        }
      } else if (card.state === 2) {
        if (card.due <= now) {
          dueReviewCount++;
        }
      }
    }

    const newAvailableToday = Math.min(totalNewCards, remainingNewAllowance);

    return {
      dueNowCount: dueLearningCount + dueReviewCount + newAvailableToday,
      dueReviewCount,
      dueLearningCount,
      newAvailableToday,
      reviewedTodayCount: todayLogs.length,
      totalCards: allCards.length,
      dailyNewCardsLimit,
    };
  },
});

/**
 * Full study queue for the active SRS session.
 * Priority order: overdue learning/relearning -> due review -> new cards (capped) -> upcoming intra-day learning.
 */
export const listDueQueue = query({
  args: {
    nowMs: v.optional(v.number()),
    dayStartMs: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) {
      return {
        queue: [],
        nextUpcomingDueAt: null as number | null,
        stats: {
          dueNowCount: 0,
          dueLearningCount: 0,
          dueReviewCount: 0,
          newAvailableToday: 0,
          reviewedTodayCount: 0,
          totalCards: 0,
          dailyNewCardsLimit: DEFAULT_DAILY_NEW_CARDS_LIMIT,
        },
      };
    }

    const now = args.nowMs ?? Date.now();
    const dayStart = args.dayStartMs ?? getStartOfUtcDayMs(now);

    const [settings, allCards, todayLogs, allTerms] = await Promise.all([
      ctx.db
        .query("userSettings")
        .withIndex("by_user", (q) => q.eq("userId", userId))
        .unique(),
      ctx.db
        .query("cards")
        .withIndex("by_user_due", (q) => q.eq("userId", userId))
        .collect(),
      ctx.db
        .query("reviewLogs")
        .withIndex("by_user_reviewedAt", (q) =>
          q.eq("userId", userId).gte("reviewedAt", dayStart)
        )
        .collect(),
      ctx.db
        .query("terms")
        .withIndex("by_user_word", (q) => q.eq("userId", userId))
        .collect(),
    ]);

    const termsById = new Map(allTerms.map((t) => [t._id, t]));
    const dailyNewCardsLimit =
      settings?.dailyNewCardsLimit ?? DEFAULT_DAILY_NEW_CARDS_LIMIT;

    let newIntroducedToday = 0;
    for (const log of todayLogs) {
      if (log.stateBefore === 0) newIntroducedToday++;
    }
    const remainingNewAllowance = Math.max(
      0,
      dailyNewCardsLimit - newIntroducedToday
    );

    const learningDueNow: typeof allCards = [];
    const learningAhead: typeof allCards = [];
    const reviewDue: typeof allCards = [];
    const newCards: typeof allCards = [];
    let nextUpcomingDueAt: number | null = null;

    for (const card of allCards) {
      if (card.state === 0) {
        newCards.push(card);
      } else if (card.state === 1 || card.state === 3) {
        if (card.due <= now) {
          learningDueNow.push(card);
        } else if (card.due <= now + LEARNING_AHEAD_WINDOW_MS) {
          learningAhead.push(card);
        } else if (nextUpcomingDueAt === null || card.due < nextUpcomingDueAt) {
          nextUpcomingDueAt = card.due;
        }
      } else if (card.state === 2) {
        if (card.due <= now) {
          reviewDue.push(card);
        } else if (nextUpcomingDueAt === null || card.due < nextUpcomingDueAt) {
          nextUpcomingDueAt = card.due;
        }
      }
    }

    learningDueNow.sort((a, b) => a.due - b.due);
    reviewDue.sort((a, b) => a.due - b.due);
    newCards.sort((a, b) => a._creationTime - b._creationTime);
    learningAhead.sort((a, b) => a.due - b.due);

    const selectedNew = newCards.slice(0, remainingNewAllowance);
    const ordered = [
      ...learningDueNow,
      ...reviewDue,
      ...selectedNew,
      ...learningAhead,
    ];

    const queue = await Promise.all(
      ordered.map(async (card) => {
        const term = termsById.get(card.termId);
        const audioUrl = card.audioStorageId
          ? await ctx.storage.getUrl(card.audioStorageId)
          : null;
        return {
          ...card,
          learningStep: card.learningStep ?? 0,
          termStatus: term?.status ?? 1,
          customPinyin: term?.customPinyin,
          customNote: term?.customNote,
          audioUrl,
        };
      })
    );

    return {
      queue,
      nextUpcomingDueAt,
      stats: {
        dueNowCount: queue.length,
        dueLearningCount: learningDueNow.length + learningAhead.length,
        dueReviewCount: reviewDue.length,
        newAvailableToday: selectedNew.length,
        reviewedTodayCount: todayLogs.length,
        totalCards: allCards.length,
        dailyNewCardsLimit,
      },
    };
  },
});

/**
 * List all cards owned by the user (for card management tab).
 */
export const listMine = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return [];

    const cards = await ctx.db
      .query("cards")
      .withIndex("by_user_due", (q) => q.eq("userId", userId))
      .collect();

    return cards.sort((a, b) => b._creationTime - a._creationTime);
  },
});

/**
 * Lightweight map of mined words -> card modes for displaying mined indicators in the Reader.
 */
export const listMinedWords = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return [];

    const cards = await ctx.db
      .query("cards")
      .withIndex("by_user_due", (q) => q.eq("userId", userId))
      .collect();

    const byWord = new Map<string, Set<"reading" | "listening">>();
    for (const card of cards) {
      let set = byWord.get(card.targetWord);
      if (!set) {
        set = new Set();
        byWord.set(card.targetWord, set);
      }
      set.add(card.cardMode);
    }

    return Array.from(byWord.entries()).map(([word, modes]) => ({
      word,
      modes: Array.from(modes),
    }));
  },
});

/**
 * Create one or two sibling SRS cards (reading and/or listening) from a context sentence.
 */
export const createCards = mutation({
  args: {
    word: v.string(),
    sentence: v.string(),
    sentenceTranslation: v.optional(v.string()),
    modes: v.array(cardModeValidator),
    sourceType: sourceTypeValidator,
    sourceDocId: v.optional(v.id("documents")),
    customPinyin: v.optional(v.string()),
    customNote: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new ConvexError("Authentication required.");

    const word = args.word.trim();
    const sentence = args.sentence.trim();
    if (!word) throw new ConvexError("Target word cannot be empty.");
    if (!sentence) throw new ConvexError("Context sentence cannot be empty.");

    const uniqueModes = Array.from(new Set(args.modes));
    if (uniqueModes.length === 0) {
      throw new ConvexError("Select at least one card mode.");
    }

    const now = Date.now();
    const translation = args.sentenceTranslation?.trim() || undefined;

    // Ensure matching term exists and is at least status 1 (unless ignored or higher)
    let term = await ctx.db
      .query("terms")
      .withIndex("by_user_word", (q) =>
        q.eq("userId", userId).eq("word", word)
      )
      .unique();

    if (!term) {
      const termId = await ctx.db.insert("terms", {
        userId,
        word,
        status: 1,
        customPinyin: args.customPinyin?.trim() || undefined,
        customNote: args.customNote?.trim() || undefined,
        updatedAt: now,
      });
      term = await ctx.db.get(termId);
    } else if (term.status === 0) {
      await ctx.db.patch(term._id, { status: 1, updatedAt: now });
    }

    if (!term) {
      throw new ConvexError("Failed to create vocabulary term.");
    }

    // Check existing cards for this term to avoid exact duplicates
    const existingForTerm = await ctx.db
      .query("cards")
      .withIndex("by_user_term", (q) =>
        q.eq("userId", userId).eq("termId", term._id)
      )
      .collect();

    const scheduler = getScheduler();
    const createdIds: string[] = [];
    let skipped = 0;

    for (const mode of uniqueModes) {
      const duplicate = existingForTerm.some(
        (c) => c.cardMode === mode && c.sentence.trim() === sentence
      );
      if (duplicate) {
        skipped++;
        continue;
      }

      const initial = scheduler.createNewCard(now);
      const id = await ctx.db.insert("cards", {
        userId,
        termId: term._id,
        targetWord: word,
        cardMode: mode,
        sentence,
        sentenceTranslation: translation,
        sourceType: args.sourceType,
        sourceDocId: args.sourceDocId,
        schedulerName: initial.schedulerName,
        due: initial.due,
        stability: initial.stability,
        stabilityFast: initial.stabilityFast,
        difficulty: initial.difficulty,
        elapsedDays: initial.elapsedDays,
        scheduledDays: initial.scheduledDays,
        reps: initial.reps,
        lapses: initial.lapses,
        state: initial.state,
        lastReview: initial.lastReview,
        learningStep: initial.learningStep,
      });
      createdIds.push(id);
    }

    return { createdCount: createdIds.length, skippedCount: skipped };
  },
});

/**
 * Submit a single SRS review rating (1..4):
 * - Runs IScheduler (FSRS-6)
 * - Appends immutable entry to reviewLogs (durationMs capped at 60,000 ms)
 * - Updates card state
 * - Syncs terms.status automatically
 */
export const submitReview = mutation({
  args: {
    cardId: v.id("cards"),
    rating: v.number(),
    durationMs: v.number(),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new ConvexError("Authentication required.");

    if (!isValidRating(args.rating)) {
      throw new ConvexError("Rating must be 1 (Again), 2 (Hard), 3 (Good), or 4 (Easy).");
    }

    const card = await ctx.db.get(args.cardId);
    if (!card || card.userId !== userId) {
      throw new ConvexError("Card not found or permission denied.");
    }

    const now = Date.now();
    const safeDurationMs = clampReviewDurationMs(args.durationMs);
    const scheduler = getScheduler();
    const currentState = toSchedulerCardState(card);
    const result = scheduler.schedule(currentState, args.rating, now, card._id);

    // 1. Append-only review log (immutable history for stats, export, RWKV-SRS)
    await ctx.db.insert("reviewLogs", {
      userId,
      cardId: card._id,
      termId: card.termId,
      cardMode: card.cardMode,
      sourceType: card.sourceType,
      rating: args.rating,
      reviewedAt: now,
      durationMs: safeDurationMs,
      scheduledDaysBefore: result.scheduledDaysBefore,
      stateBefore: result.stateBefore,
    });

    // 2. Persist updated scheduler state on the card
    await ctx.db.patch(card._id, {
      schedulerName: result.nextCard.schedulerName,
      due: result.nextCard.due,
      stability: result.nextCard.stability,
      stabilityFast: result.nextCard.stabilityFast,
      difficulty: result.nextCard.difficulty,
      elapsedDays: result.nextCard.elapsedDays,
      scheduledDays: result.nextCard.scheduledDays,
      reps: result.nextCard.reps,
      lapses: result.nextCard.lapses,
      state: result.nextCard.state,
      lastReview: result.nextCard.lastReview,
      learningStep: result.nextCard.learningStep,
    });

    // 3. Auto-sync vocabulary term status
    const term = await ctx.db.get(card.termId);
    let updatedTermStatus: number | null = null;
    if (term) {
      const nextStatus = deriveTermStatusFromReview(
        term.status,
        result.nextCard,
        args.rating
      );
      if (nextStatus !== term.status) {
        await ctx.db.patch(term._id, {
          status: nextStatus,
          updatedAt: now,
        });
      }
      updatedTermStatus = nextStatus;
    }

    return {
      due: result.nextCard.due,
      intervalMs: result.intervalMs,
      scheduledDays: result.nextCard.scheduledDays,
      state: result.nextCard.state,
      termStatus: updatedTermStatus,
    };
  },
});

/**
 * Delete a card owned by the user.
 * Note: reviewLogs remain strictly append-only and are never deleted.
 */
export const removeCard = mutation({
  args: { cardId: v.id("cards") },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new ConvexError("Authentication required.");

    const card = await ctx.db.get(args.cardId);
    if (!card || card.userId !== userId) {
      throw new ConvexError("Card not found or permission denied.");
    }

    await ctx.db.delete(card._id);
  },
});
