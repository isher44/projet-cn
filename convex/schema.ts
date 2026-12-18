import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const cardModeValidator = v.union(
  v.literal("reading"),
  v.literal("listening")
);

export const sourceTypeValidator = v.union(
  v.literal("reader"),
  v.literal("ai_story"),
  v.literal("srt"),
  v.literal("youtube"),
  v.literal("starter")
);

export const documentTypeValidator = v.union(
  v.literal("text"),
  v.literal("ai_story"),
  v.literal("srt"),
  v.literal("youtube"),
  v.literal("starter")
);

export const showPinyinModeValidator = v.union(
  v.literal("never"),
  v.literal("unknown_only"),
  v.literal("always")
);

export const syntaxRoleValidator = v.union(
  v.literal("subject"),
  v.literal("time"),
  v.literal("location"),
  v.literal("verb"),
  v.literal("particle"),
  v.literal("object"),
  v.literal("modifier"),
  v.literal("other")
);

export default defineSchema({
  // App-owned users table linked to @convex-dev/auth
  users: defineTable({
    createdAt: v.number(),
  }),

  // 1. Vocabulary graph (Lute v3 style)
  terms: defineTable({
    userId: v.id("users"),
    word: v.string(), // Simplified characters (e.g. "喜欢")
    customPinyin: v.optional(v.string()), // Manual override for polyphones
    // -1: ignored, 0: unknown, 1..4: learning, 5: known
    status: v.number(),
    customNote: v.optional(v.string()), // Personal note or saved AI nuance
    updatedAt: v.number(),
  })
    .index("by_user_word", ["userId", "word"])
    .index("by_user_status", ["userId", "status"]),

  // 2. SRS cards (mined sentences in context, driven by IScheduler)
  cards: defineTable({
    userId: v.id("users"),
    termId: v.id("terms"),
    targetWord: v.string(),
    cardMode: cardModeValidator,
    sentence: v.string(),
    sentenceTranslation: v.optional(v.string()),
    sourceType: sourceTypeValidator,
    sourceDocId: v.optional(v.id("documents")),
    audioStorageId: v.optional(v.id("_storage")),

    // Scheduler state (ts-fsrs compatible, FSRS-7 dual-trace)
    schedulerName: v.string(), // "fsrs-7"
    due: v.number(),
    stability: v.number(),
    stabilityFast: v.optional(v.number()),
    difficulty: v.number(),
    elapsedDays: v.number(),
    scheduledDays: v.number(),
    reps: v.number(),
    lapses: v.number(),
    state: v.number(), // 0: New, 1: Learning, 2: Review, 3: Relearning
    lastReview: v.optional(v.number()),
    learningStep: v.optional(v.number()),
  })
    .index("by_user_due", ["userId", "due"])
    .index("by_user_term", ["userId", "termId"]),

  // 3. Immutable review log (append-only for stats, export, and RWKV-SRS compatibility)
  reviewLogs: defineTable({
    userId: v.id("users"),
    cardId: v.id("cards"),
    termId: v.id("terms"),
    cardMode: cardModeValidator,
    sourceType: sourceTypeValidator,
    rating: v.number(), // 1: Again, 2: Hard, 3: Good, 4: Easy
    reviewedAt: v.number(), // Exact ms timestamp
    durationMs: v.number(), // Response duration in ms (capped at 60,000 ms)
    scheduledDaysBefore: v.number(),
    stateBefore: v.number(),
  })
    .index("by_user_reviewedAt", ["userId", "reviewedAt"])
    .index("by_card", ["cardId"]),

  // 4. Reading documents, AI stories, .srt scripts, or YouTube transcripts
  documents: defineTable({
    userId: v.id("users"),
    title: v.string(),
    type: documentTypeValidator,
    sourceUrl: v.optional(v.string()),
    content: v.string(),
    knownRatio: v.optional(v.number()), // Cached ratio 0..1
    isShared: v.optional(v.boolean()), // Visible read-only to other users when true
    audioStorageId: v.optional(v.id("_storage")),
    // Serialized Azure WordBoundary timestamps: Array<{ offsetMs, durationMs, text }>
    audioWordBoundaries: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_user_created", ["userId", "createdAt"])
    .index("by_shared", ["isShared", "createdAt"]),

  // 5. Shared cache of "Sentence X-Ray" syntactic analyses
  sentenceAnalyses: defineTable({
    sentenceHash: v.string(),
    sentence: v.string(),
    translation: v.string(),
    chunks: v.array(
      v.object({
        id: v.number(),
        zh: v.string(),
        role: syntaxRoleValidator,
        translatedText: v.string(),
        grammarNote: v.optional(v.string()),
      })
    ),
    createdAt: v.number(),
  }).index("by_hash", ["sentenceHash"]),

  // 6. User preferences (showPinyinMode defaults to "never" per pedagogical hygiene)
  userSettings: defineTable({
    userId: v.id("users"),
    hskLevel: v.number(), // 1..6
    dailyNewCardsLimit: v.number(), // Recommended: 10..15
    showPinyinMode: showPinyinModeValidator,
    toneColorsEnabled: v.optional(v.boolean()),
    preferredVoice: v.optional(v.string()),
  }).index("by_user", ["userId"]),
});
