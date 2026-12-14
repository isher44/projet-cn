import { mutation, query } from "./_generated/server";
import { ConvexError, v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import { documentTypeValidator } from "./schema";

export const listMineAndShared = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return [];

    const [mine, shared] = await Promise.all([
      ctx.db
        .query("documents")
        .withIndex("by_user_created", (q) => q.eq("userId", userId))
        .order("desc")
        .collect(),
      ctx.db
        .query("documents")
        .withIndex("by_shared", (q) => q.eq("isShared", true))
        .order("desc")
        .collect(),
    ]);

    const seen = new Set(mine.map((doc) => doc._id));
    const merged = [...mine];
    for (const doc of shared) {
      if (!seen.has(doc._id)) {
        seen.add(doc._id);
        merged.push(doc);
      }
    }

    return merged
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((doc) => ({
        ...doc,
        isOwner: doc.userId === userId,
      }));
  },
});

export const getById = query({
  args: { id: v.id("documents") },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return null;

    const doc = await ctx.db.get(args.id);
    if (!doc) return null;
    if (doc.userId !== userId && !doc.isShared) return null;

    return {
      ...doc,
      isOwner: doc.userId === userId,
    };
  },
});

export const create = mutation({
  args: {
    title: v.string(),
    type: documentTypeValidator,
    content: v.string(),
    sourceUrl: v.optional(v.string()),
    isShared: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new ConvexError("Authentication required.");

    const title = args.title.trim();
    const content = args.content.trim();
    if (!title) throw new ConvexError("Document title is required.");
    if (!content) throw new ConvexError("Document content is required.");

    return await ctx.db.insert("documents", {
      userId,
      title,
      type: args.type,
      content,
      sourceUrl: args.sourceUrl?.trim() || undefined,
      isShared: args.isShared ?? false,
      createdAt: Date.now(),
    });
  },
});

export const updateSharing = mutation({
  args: {
    id: v.id("documents"),
    isShared: v.boolean(),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new ConvexError("Authentication required.");

    const doc = await ctx.db.get(args.id);
    if (!doc || doc.userId !== userId) {
      throw new ConvexError("Document not found or permission denied.");
    }

    await ctx.db.patch(args.id, { isShared: args.isShared });
  },
});

export const updateKnownRatio = mutation({
  args: {
    id: v.id("documents"),
    knownRatio: v.number(),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new ConvexError("Authentication required.");

    const doc = await ctx.db.get(args.id);
    if (!doc || doc.userId !== userId) return;

    const clamped = Math.max(0, Math.min(1, args.knownRatio));
    await ctx.db.patch(args.id, { knownRatio: clamped });
  },
});

export const remove = mutation({
  args: { id: v.id("documents") },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new ConvexError("Authentication required.");

    const doc = await ctx.db.get(args.id);
    if (!doc || doc.userId !== userId) {
      throw new ConvexError("Document not found or permission denied.");
    }

    await ctx.db.delete(args.id);
  },
});

export const importStarterDocuments = mutation({
  args: {
    documents: v.array(
      v.object({
        title: v.string(),
        content: v.string(),
      })
    ),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new ConvexError("Authentication required.");

    const existing = await ctx.db
      .query("documents")
      .withIndex("by_user_created", (q) => q.eq("userId", userId))
      .collect();
    const existingTitles = new Set(existing.map((d) => d.title));

    let inserted = 0;
    const baseTime = Date.now();
    for (let i = 0; i < args.documents.length; i++) {
      const item = args.documents[i];
      if (existingTitles.has(item.title)) continue;
      existingTitles.add(item.title);
      await ctx.db.insert("documents", {
        userId,
        title: item.title,
        type: "starter",
        content: item.content,
        isShared: false,
        createdAt: baseTime + i,
      });
      inserted++;
    }

    return { inserted, skipped: args.documents.length - inserted };
  },
});
