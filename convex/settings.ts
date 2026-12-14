import { mutation, query } from "./_generated/server";
import { ConvexError, v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import { showPinyinModeValidator } from "./schema";

export const getMine = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return null;

    const existing = await ctx.db
      .query("userSettings")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .unique();

    if (existing) return existing;

    return {
      userId,
      hskLevel: 1,
      dailyNewCardsLimit: 12,
      showPinyinMode: "never" as const,
      toneColorsEnabled: true,
      preferredVoice: undefined,
    };
  },
});

export const update = mutation({
  args: {
    hskLevel: v.optional(v.number()),
    dailyNewCardsLimit: v.optional(v.number()),
    showPinyinMode: v.optional(showPinyinModeValidator),
    toneColorsEnabled: v.optional(v.boolean()),
    preferredVoice: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new ConvexError("Authentication required.");

    const existing = await ctx.db
      .query("userSettings")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .unique();

    if (existing) {
      await ctx.db.patch(existing._id, {
        ...(args.hskLevel !== undefined ? { hskLevel: args.hskLevel } : {}),
        ...(args.dailyNewCardsLimit !== undefined
          ? { dailyNewCardsLimit: args.dailyNewCardsLimit }
          : {}),
        ...(args.showPinyinMode !== undefined
          ? { showPinyinMode: args.showPinyinMode }
          : {}),
        ...(args.toneColorsEnabled !== undefined
          ? { toneColorsEnabled: args.toneColorsEnabled }
          : {}),
        ...(args.preferredVoice !== undefined
          ? { preferredVoice: args.preferredVoice }
          : {}),
      });
      return existing._id;
    }

    return await ctx.db.insert("userSettings", {
      userId,
      hskLevel: args.hskLevel ?? 1,
      dailyNewCardsLimit: args.dailyNewCardsLimit ?? 12,
      showPinyinMode: args.showPinyinMode ?? "never",
      toneColorsEnabled: args.toneColorsEnabled ?? true,
      preferredVoice: args.preferredVoice,
    });
  },
});
