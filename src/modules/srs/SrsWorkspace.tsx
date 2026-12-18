"use client";

import Link from "next/link";
import { useMutation, useQuery } from "convex/react";
import { useEffect, useMemo, useState } from "react";
import { api } from "../../../convex/_generated/api";
import { formatIntervalLabel, ReviewRating } from "@/core/scheduler";
import { useDictReady } from "@/modules/reader/useDictReady";
import { QueueCardItem, ReviewCardView } from "./ReviewCardView";
import {
  BookOpen,
  CheckCircle2,
  Clock,
  Headphones,
  Layers,
  Loader2,
  RefreshCw,
  Search,
  Trash2,
} from "lucide-react";

type SrsTab = "review" | "deck";

function getLocalDayStartMs(): number {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function formatNextDue(dueMs: number, nowMs: number): string {
  const diff = dueMs - nowMs;
  if (diff <= 0) return "Maintenant";
  return `dans ${formatIntervalLabel(diff)}`;
}

const CARD_STATE_BADGE: Record<number, { label: string; cls: string }> = {
  0: {
    label: "Nouvelle",
    cls: "bg-sky-500/12 text-sky-700 dark:text-sky-300",
  },
  1: {
    label: "Apprentissage",
    cls: "bg-amber-500/12 text-amber-800 dark:text-amber-300",
  },
  2: {
    label: "Révision",
    cls: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
  },
  3: {
    label: "Réapprentissage",
    cls: "bg-red-500/12 text-red-700 dark:text-red-300",
  },
};

export function SrsWorkspace() {
  const { ready: dictsReady } = useDictReady();
  const [tab, setTab] = useState<SrsTab>("review");
  const [clockMs, setClockMs] = useState(() => Date.now());
  const [dayStartMs] = useState(() => getLocalDayStartMs());
  const [submitting, setSubmitting] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [modeFilter, setModeFilter] = useState<"all" | "reading" | "listening">(
    "all"
  );

  // Refresh clock every 30s so intra-day learning cards become due automatically
  useEffect(() => {
    const id = window.setInterval(() => setClockMs(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const queueData = useQuery(api.srs.listDueQueue, {
    nowMs: clockMs,
    dayStartMs,
  });
  const allCards = useQuery(api.srs.listMine);
  const settings = useQuery(api.settings.getMine);

  const submitReview = useMutation(api.srs.submitReview);
  const removeCard = useMutation(api.srs.removeCard);

  const activeCard: QueueCardItem | null = queueData?.queue[0] ?? null;

  const filteredCards = useMemo(() => {
    if (!allCards) return [];
    const q = searchQuery.trim().toLowerCase();
    return allCards.filter((card) => {
      if (modeFilter !== "all" && card.cardMode !== modeFilter) return false;
      if (!q) return true;
      return (
        card.targetWord.toLowerCase().includes(q) ||
        card.sentence.toLowerCase().includes(q) ||
        (card.sentenceTranslation?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [allCards, searchQuery, modeFilter]);

  function showToast(msg: string) {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 2400);
  }

  async function handleRate(rating: ReviewRating, durationMs: number) {
    if (!activeCard) return;
    setSubmitting(true);
    try {
      const res = await submitReview({
        cardId: activeCard._id,
        rating,
        durationMs,
      });
      setClockMs(Date.now());
      const nextLabel = formatIntervalLabel(res.intervalMs);
      showToast(
        res.termStatus === 5
          ? `Prochaine révision : ${nextLabel} · « ${activeCard.targetWord} » passe Connu !`
          : `Prochaine révision : ${nextLabel}`
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "Erreur lors de l'enregistrement."
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (!queueData || !dictsReady) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
        <Loader2 className="size-6 animate-spin text-sky-600" aria-hidden="true" />
        <p className="text-sm font-medium">
          Préparation de ta session SRS (FSRS-7)…
        </p>
      </div>
    );
  }

  const { stats, nextUpcomingDueAt } = queueData;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-5 px-4 py-5 sm:px-6 sm:py-7">
      {/* Header & Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
            Révisions SRS
          </h1>
          <p className="mt-0.5 text-xs text-muted sm:text-sm">
            FSRS-7 · {stats.reviewedTodayCount} révisée
            {stats.reviewedTodayCount > 1 ? "s" : ""} aujourd&apos;hui ·{" "}
            {stats.totalCards} carte{stats.totalCards > 1 ? "s" : ""} au total
          </p>
        </div>

        <div
          className="grid grid-cols-2 rounded-xl border border-border bg-surface-muted p-1 text-xs font-medium"
          role="tablist"
          aria-label="Vue SRS"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === "review"}
            onClick={() => setTab("review")}
            className={`min-h-9 rounded-lg px-3 transition ${
              tab === "review"
                ? "bg-surface text-foreground shadow-xs"
                : "text-muted hover:text-foreground"
            }`}
          >
            Réviser ({stats.dueNowCount})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "deck"}
            onClick={() => setTab("deck")}
            className={`min-h-9 rounded-lg px-3 transition ${
              tab === "deck"
                ? "bg-surface text-foreground shadow-xs"
                : "text-muted hover:text-foreground"
            }`}
          >
            Mes cartes ({stats.totalCards})
          </button>
        </div>
      </div>

      {tab === "review" ? (
        <>
          {/* Compact Queue Counter Strip */}
          <div className="grid grid-cols-3 gap-2.5 text-center">
            <div className="rounded-xl border border-border bg-surface px-3 py-2">
              <div className="text-[11px] text-muted">Nouvelles</div>
              <div className="text-base font-bold text-sky-600 dark:text-sky-400">
                {stats.newAvailableToday}
              </div>
            </div>
            <div className="rounded-xl border border-border bg-surface px-3 py-2">
              <div className="text-[11px] text-muted">En cours</div>
              <div className="text-base font-bold text-amber-600 dark:text-amber-400">
                {stats.dueLearningCount}
              </div>
            </div>
            <div className="rounded-xl border border-border bg-surface px-3 py-2">
              <div className="text-[11px] text-muted">À revoir</div>
              <div className="text-base font-bold text-emerald-600 dark:text-emerald-400">
                {stats.dueReviewCount}
              </div>
            </div>
          </div>

          {activeCard ? (
            <ReviewCardView
              key={`${activeCard._id}-${activeCard.reps}-${activeCard.lapses}`}
              card={activeCard}
              toneColorsEnabled={settings?.toneColorsEnabled ?? true}
              submitting={submitting}
              onRate={handleRate}
            />
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-border bg-surface p-8 text-center">
              {stats.totalCards === 0 ? (
                <>
                  <Layers
                    className="mb-3 size-11 text-muted/45"
                    aria-hidden="true"
                  />
                  <h2 className="text-base font-semibold">
                    Aucune carte SRS pour le moment
                  </h2>
                  <p className="mx-auto mt-1.5 max-w-md text-sm text-muted">
                    Ouvre un texte dans le <strong>Lecteur</strong>, sélectionne
                    un mot qui t&apos;intéresse et appuie sur{" "}
                    <kbd className="rounded border border-border px-1.5 py-0.5 text-xs">
                      s
                    </kbd>{" "}
                    (ou <strong>Créer carte SRS</strong>) pour miner ta première
                    phrase en mode Lecture ou Écoute.
                  </p>
                  <Link
                    href="/"
                    className="mt-5 inline-flex min-h-10 items-center gap-2 rounded-xl bg-slate-900 px-4 text-sm font-medium text-white hover:bg-slate-800 dark:bg-sky-500 dark:text-slate-950"
                  >
                    <BookOpen className="size-4" aria-hidden="true" />
                    <span>Aller dans le Lecteur</span>
                  </Link>
                </>
              ) : (
                <>
                  <CheckCircle2
                    className="mb-3 size-11 text-emerald-600 dark:text-emerald-400"
                    aria-hidden="true"
                  />
                  <h2 className="text-base font-semibold">
                    Session terminée pour le moment !
                  </h2>
                  <p className="mt-1.5 max-w-md text-sm text-muted">
                    Tu as fait {stats.reviewedTodayCount} révision
                    {stats.reviewedTodayCount > 1 ? "s" : ""} aujourd&apos;hui
                    (limite quotidienne de nouvelles cartes :{" "}
                    {stats.dailyNewCardsLimit}).
                  </p>
                  {nextUpcomingDueAt && (
                    <p className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-surface-muted px-3 py-1.5 text-xs font-medium text-foreground">
                      <Clock className="size-3.5 text-muted" aria-hidden="true" />
                      <span>
                        Prochaine carte prévue{" "}
                        {formatNextDue(nextUpcomingDueAt, clockMs)}
                      </span>
                    </p>
                  )}
                  <div className="mt-5 flex flex-wrap justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => setClockMs(Date.now())}
                      className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-border px-4 text-sm font-medium text-muted hover:bg-surface-muted hover:text-foreground"
                    >
                      <RefreshCw className="size-4" aria-hidden="true" />
                      <span>Vérifier</span>
                    </button>
                    <Link
                      href="/"
                      className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-slate-900 px-4 text-sm font-medium text-white hover:bg-slate-800 dark:bg-sky-500 dark:text-slate-950"
                    >
                      <BookOpen className="size-4" aria-hidden="true" />
                      <span>Lire et miner</span>
                    </Link>
                  </div>
                </>
              )}
            </div>
          )}
        </>
      ) : (
        /* Deck Management Tab */
        <section className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-48">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Rechercher un mot ou une phrase…"
                aria-label="Rechercher dans mes cartes SRS"
                className="min-h-10 w-full rounded-xl border border-border bg-surface pr-3 pl-9 text-sm"
              />
            </div>

            <div className="flex rounded-xl border border-border bg-surface-muted p-1 text-xs font-medium">
              {(
                [
                  { id: "all", label: "Toutes" },
                  { id: "reading", label: "Lecture" },
                  { id: "listening", label: "Écoute" },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setModeFilter(f.id)}
                  className={`min-h-8 rounded-lg px-2.5 transition ${
                    modeFilter === f.id
                      ? "bg-surface text-foreground shadow-xs"
                      : "text-muted hover:text-foreground"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {filteredCards.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border bg-surface p-8 text-center text-sm text-muted">
              Aucune carte ne correspond à ce filtre.
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredCards.map((card) => {
                const badge = CARD_STATE_BADGE[card.state] ?? CARD_STATE_BADGE[0];
                return (
                  <div
                    key={card._id}
                    className="flex items-start justify-between gap-3 rounded-xl border border-border bg-surface p-4"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          lang="zh-Hans"
                          className="zh-text text-lg font-bold leading-none"
                        >
                          {card.targetWord}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium ${
                            card.cardMode === "listening"
                              ? "bg-violet-500/12 text-violet-700 dark:text-violet-300"
                              : "bg-sky-500/12 text-sky-700 dark:text-sky-300"
                          }`}
                        >
                          {card.cardMode === "listening" ? (
                            <Headphones className="size-3" aria-hidden="true" />
                          ) : (
                            <BookOpen className="size-3" aria-hidden="true" />
                          )}
                          <span>
                            {card.cardMode === "listening" ? "Écoute" : "Lecture"}
                          </span>
                        </span>
                        <span
                          className={`rounded-md px-1.5 py-0.5 text-[11px] font-medium ${badge.cls}`}
                        >
                          {badge.label}
                        </span>
                      </div>
                      <p lang="zh-Hans" className="text-sm text-foreground/90">
                        {card.sentence}
                      </p>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-muted">
                        <span>
                          Échéance : {formatNextDue(card.due, clockMs)}
                        </span>
                        <span>Reps : {card.reps}</span>
                        {card.lapses > 0 && <span>Oublis : {card.lapses}</span>}
                        {card.stability > 0 && (
                          <span>Stabilité : {card.stability.toFixed(1)} j</span>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => void removeCard({ cardId: card._id })}
                      className="grid size-8 shrink-0 place-items-center rounded-lg text-muted hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                      aria-label={`Supprimer la carte ${card.targetWord}`}
                      title="Supprimer cette carte"
                    >
                      <Trash2 className="size-3.5" aria-hidden="true" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Toast feedback */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 left-1/2 z-50 -translate-x-1/2 rounded-full bg-slate-900 px-4 py-2 text-xs font-medium text-white shadow-lg sm:bottom-5 dark:bg-sky-500 dark:text-slate-950"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
