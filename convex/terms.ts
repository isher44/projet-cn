import { mutation, query } from "./_generated/server";
import { ConvexError, v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";

function validateStatus(status: number): void {
  if (!Number.isInteger(status) || status < -1 || status > 5) {
    throw new ConvexError("Term status must be an integer between -1 and 5.");
  }
}

export const listMine = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return [];

    return await ctx.db
      .query("terms")
      .withIndex("by_user_word", (q) => q.eq("userId", userId))
      .collect();
  },
});

export const upsertTerm = mutation({
  args: {
    word: v.string(),
    status: v.number(),
    customPinyin: v.optional(v.string()),
    customNote: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new ConvexError("Authentication required.");

    const word = args.word.trim();
    if (!word) throw new ConvexError("Word cannot be empty.");
    validateStatus(args.status);

    const existing = await ctx.db
      .query("terms")
      .withIndex("by_user_word", (q) =>
        q.eq("userId", userId).eq("word", word)
      )
      .unique();

    const now = Date.now();
    if (existing) {
      await ctx.db.patch(existing._id, {
        status: args.status,
        ...(args.customPinyin !== undefined
          ? { customPinyin: args.customPinyin || undefined }
          : {}),
        ...(args.customNote !== undefined
          ? { customNote: args.customNote || undefined }
          : {}),
        updatedAt: now,
      });
      return existing._id;
    }

    return await ctx.db.insert("terms", {
      userId,
      word,
      status: args.status,
      customPinyin: args.customPinyin || undefined,
      customNote: args.customNote || undefined,
      updatedAt: now,
    });
  },
});

export const importStarterTerms = mutation({
  args: {
    words: v.array(v.string()),
    defaultStatus: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new ConvexError("Authentication required.");

    const status = args.defaultStatus ?? 1;
    validateStatus(status);

    const existingTerms = await ctx.db
      .query("terms")
      .withIndex("by_user_word", (q) => q.eq("userId", userId))
      .collect();
    const existingSet = new Set(existingTerms.map((t) => t.word));

    const now = Date.now();
    let inserted = 0;

    for (const rawWord of args.words) {
      const word = rawWord.trim();
      if (!word || existingSet.has(word)) continue;
      existingSet.add(word);
      await ctx.db.insert("terms", {
        userId,
        word,
        status,
        updatedAt: now,
      });
      inserted++;
    }

    return { inserted, skipped: args.words.length - inserted };
  },
});
