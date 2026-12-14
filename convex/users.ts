import { internalMutation, query } from "./_generated/server";
import { v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";

export const createUserPassword = internalMutation({
  args: {
    method: v.object({
      name: v.literal("usernamePassword"),
      profile: v.object({}),
    }),
  },
  returns: v.id("users"),
  handler: async (ctx) => {
    const now = Date.now();
    const userId = await ctx.db.insert("users", { createdAt: now });

    // Default user settings enforce pedagogical hygiene (no permanent Pinyin)
    await ctx.db.insert("userSettings", {
      userId,
      hskLevel: 1,
      dailyNewCardsLimit: 12,
      showPinyinMode: "never",
      toneColorsEnabled: true,
    });

    return userId;
  },
});

export const currentUser = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return null;

    const user = await ctx.db.get(userId);
    if (!user) return null;

    const settings = await ctx.db
      .query("userSettings")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .unique();

    return {
      userId,
      createdAt: user.createdAt,
      settings: settings ?? {
        hskLevel: 1,
        dailyNewCardsLimit: 12,
        showPinyinMode: "never" as const,
        toneColorsEnabled: true,
      },
    };
  },
});
