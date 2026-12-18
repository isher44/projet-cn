"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Id } from "../../../convex/_generated/dataModel";
import {
  decomposeIntoDictWords,
  formatFreqBadge,
  lookup,
} from "@/core/dict-db";
import {
  analyzePinyin,
  parseMarkedPinyin,
  toneClassName,
} from "@/core/nlp-zh";
import { speakChineseText, stopChineseAudio } from "@/core/speech";
import {
  clampReviewDurationMs,
  formatIntervalLabel,
  getScheduler,
  normalizeCardState,
  ReviewRating,
  SchedulerCardState,
} from "@/core/scheduler";
import { STATUS_META, toTermStatus } from "@/modules/reader/types";
import { BookOpen, Eye, Headphones, Loader2, Volume2 } from "lucide-react";

export interface QueueCardItem {
  _id: Id<"cards">;
  termId: Id<"terms">;
  targetWord: string;
  cardMode: "reading" | "listening";
  sentence: string;
  sentenceTranslation?: string;
  sourceType: "reader" | "ai_story" | "srt" | "youtube" | "starter";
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
  learningStep: number;
  termStatus: number;
  customPinyin?: string;
  customNote?: string;
  audioUrl: string | null;
}

interface ReviewCardViewProps {
  card: QueueCardItem;
  toneColorsEnabled: boolean;
  submitting: boolean;
  onRate: (rating: ReviewRating, durationMs: number) => Promise<void>;
}

const RATING_BUTTONS: Array<{
  rating: ReviewRating;
  label: string;
  shortKey: string;
  className: string;
}> = [
  {
    rating: 1,
    label: "Encore",
    shortKey: "1",
    className:
      "border-red-300 bg-red-500/10 text-red-700 hover:bg-red-500/20 dark:border-red-800/70 dark:text-red-300",
  },
  {
    rating: 2,
    label: "Difficile",
    shortKey: "2",
    className:
      "border-amber-300 bg-amber-500/10 text-amber-800 hover:bg-amber-500/20 dark:border-amber-800/70 dark:text-amber-300",
  },
  {
    rating: 3,
    label: "Bien",
    shortKey: "3",
    className:
      "border-emerald-300 bg-emerald-500/12 text-emerald-800 hover:bg-emerald-500/22 dark:border-emerald-800/70 dark:text-emerald-300",
  },
  {
    rating: 4,
    label: "Facile",
    shortKey: "4",
    className:
      "border-sky-300 bg-sky-500/12 text-sky-800 hover:bg-sky-500/22 dark:border-sky-800/70 dark:text-sky-300",
  },
];

const STATE_LABELS: Record<number, string> = {
  0: "Nouvelle",
  1: "Apprentissage",
  2: "Révision",
  3: "Réapprentissage",
};

function renderSentenceWithHighlight(sentence: string, targetWord: string) {
  if (!targetWord || !sentence.includes(targetWord)) {
    return <span>{sentence}</span>;
  }

  const parts = sentence.split(targetWord);
  return parts.map((part, idx) => (
    <span key={idx}>
      {part}
      {idx < parts.length - 1 && (
        <mark className="rounded bg-sky-500/15 px-0.5 text-foreground underline decoration-sky-500/70 decoration-2 underline-offset-4">
          {targetWord}
        </mark>
      )}
    </span>
  ));
}

export function ReviewCardView({
  card,
  toneColorsEnabled,
  submitting,
  onRate,
}: ReviewCardViewProps) {
  const [revealed, setRevealed] = useState(false);
  const [playingAudio, setPlayingAudio] = useState(false);
  const [audioWarning, setAudioWarning] = useState<string | null>(null);
  const [previewNowMs] = useState(() => Date.now());

  // Visibility-aware response timer (paused when tab is backgrounded, capped at 60,000 ms)
  const accumulatedMsRef = useRef(0);
  const visibleStartRef = useRef<number | null>(null);

  useEffect(() => {
    accumulatedMsRef.current = 0;
    visibleStartRef.current =
      typeof document !== "undefined" && document.visibilityState === "hidden"
        ? null
        : Date.now();

    function handleVisibilityChange() {
      if (document.visibilityState === "hidden") {
        if (visibleStartRef.current !== null) {
          accumulatedMsRef.current += Date.now() - visibleStartRef.current;
          visibleStartRef.current = null;
        }
      } else {
        visibleStartRef.current = Date.now();
      }
    }

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [card._id]);

  const getElapsedDurationMs = useCallback((): number => {
    const running =
      visibleStartRef.current !== null
        ? Date.now() - visibleStartRef.current
        : 0;
    return clampReviewDurationMs(accumulatedMsRef.current + running);
  }, []);

  const playAudio = useCallback(
    (textToSpeak: string, useStoredAudio: boolean, allowNativeWord = false) => {
      setAudioWarning(null);
      void speakChineseText(textToSpeak, {
        audioUrl: useStoredAudio ? card.audioUrl : null,
        allowNativeWordLookup: allowNativeWord,
        rate: 0.88,
        onStart: () => setPlayingAudio(true),
        onEnd: () => setPlayingAudio(false),
      }).then((res) => {
        if (!res.ok && res.message) {
          setAudioWarning(res.message);
        }
      });
    },
    [card.audioUrl]
  );

  // Auto-play audio on card load for listening mode
  useEffect(() => {
    if (card.cardMode !== "listening") return;
    const timer = window.setTimeout(() => {
      playAudio(card.sentence, true, true);
    }, 120);
    return () => {
      window.clearTimeout(timer);
      stopChineseAudio();
    };
  }, [card._id, card.cardMode, card.sentence, playAudio]);

  // Compute preview intervals strictly via IScheduler
  const previews = useMemo(() => {
    const scheduler = getScheduler();
    const state: SchedulerCardState = {
      schedulerName: card.schedulerName,
      due: card.due,
      stability: card.stability,
      stabilityFast: card.stabilityFast,
      difficulty: card.difficulty,
      elapsedDays: card.elapsedDays,
      scheduledDays: card.scheduledDays,
      reps: card.reps,
      lapses: card.lapses,
      state: normalizeCardState(card.state),
      lastReview: card.lastReview,
      learningStep: card.learningStep,
    };
    return scheduler.preview(state, previewNowMs, card._id);
  }, [card, previewNowMs]);

  const dictEntry = useMemo(() => lookup(card.targetWord), [card.targetWord]);
  const subWordEntries = useMemo(() => {
    if (dictEntry || Array.from(card.targetWord).length < 2) return [];
    return decomposeIntoDictWords(card.targetWord)
      .map((part) => ({ part, entry: lookup(part) }))
      .filter((item) => item.entry !== null);
  }, [card.targetWord, dictEntry]);
  const freqBadge = useMemo(() => formatFreqBadge(dictEntry), [dictEntry]);

  const displayedSyllables = useMemo(() => {
    if (card.customPinyin) {
      return parseMarkedPinyin(card.customPinyin);
    }
    const analysis = analyzePinyin(card.targetWord, card.sentence);
    return analysis.syllables.map((s) => ({
      syllable: s.pinyin,
      tone: s.tone,
    }));
  }, [card.customPinyin, card.targetWord, card.sentence]);

  const handleSubmitRating = useCallback(
    (rating: ReviewRating) => {
      if (!revealed || submitting) return;
      const durationMs = getElapsedDurationMs();
      void onRate(rating, durationMs);
    },
    [revealed, submitting, getElapsedDurationMs, onRate]
  );

  // PC Keyboard shortcuts: Space (reveal), 1-4 (rate), a/r (audio sentence), w (audio word)
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === " " && !revealed) {
        e.preventDefault();
        setRevealed(true);
        return;
      }

      if (
        revealed &&
        !submitting &&
        ["1", "2", "3", "4"].includes(e.key) &&
        !e.ctrlKey &&
        !e.metaKey
      ) {
        e.preventDefault();
        handleSubmitRating(Number(e.key) as ReviewRating);
        return;
      }

      if (
        (e.key === "a" || e.key === "A" || e.key === "r" || e.key === "R") &&
        !e.ctrlKey &&
        !e.metaKey
      ) {
        e.preventDefault();
        playAudio(card.sentence, true, true);
        return;
      }

      if ((e.key === "w" || e.key === "W") && !e.ctrlKey && !e.metaKey && revealed) {
        e.preventDefault();
        playAudio(card.targetWord, false, true);
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [revealed, submitting, card.sentence, card.targetWord, handleSubmitRating, playAudio]);

  const termStatus = toTermStatus(card.termStatus);

  return (
    <div className="flex flex-1 flex-col justify-between gap-4">
      {/* Main Flashcard Surface */}
      <article className="flex flex-1 flex-col rounded-2xl border border-border bg-surface shadow-xs">
        {/* Card Meta Header */}
        <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3 text-xs">
          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-semibold ${
                card.cardMode === "listening"
                  ? "bg-violet-500/12 text-violet-700 dark:text-violet-300"
                  : "bg-sky-500/12 text-sky-700 dark:text-sky-300"
              }`}
            >
              {card.cardMode === "listening" ? (
                <>
                  <Headphones className="size-3.5" aria-hidden="true" />
                  <span>Écoute</span>
                </>
              ) : (
                <>
                  <BookOpen className="size-3.5" aria-hidden="true" />
                  <span>Lecture</span>
                </>
              )}
            </span>

            <span className="rounded-md bg-surface-muted px-2 py-0.5 text-muted">
              {STATE_LABELS[card.state] ?? "Carte"}
            </span>
          </div>

          <span
            className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${STATUS_META[termStatus].pillClass}`}
          >
            Mot : {STATUS_META[termStatus].label}
          </span>
        </div>

        {/* FRONT AREA — strict pedagogical hygiene (no Pinyin, no tone colors on front) */}
        <div className="flex flex-1 flex-col items-center justify-center px-5 py-8 text-center sm:px-8 sm:py-10">
          {card.cardMode === "reading" ? (
            <div className="max-w-xl space-y-4">
              <p
                lang="zh-Hans"
                className="zh-text text-2xl font-medium leading-[2] text-foreground sm:text-3xl"
              >
                {renderSentenceWithHighlight(card.sentence, card.targetWord)}
              </p>
              {!revealed && (
                <p className="text-xs text-muted">
                  Lis la phrase mentalement (Pinyin masqué au recto)
                </p>
              )}
            </div>
          ) : (
            <div className="flex flex-col items-center gap-4">
              <button
                type="button"
                onClick={() => playAudio(card.sentence, true, true)}
                className={`grid size-24 place-items-center rounded-full border-2 transition ${
                  playingAudio
                    ? "scale-105 border-violet-500 bg-violet-500/15 text-violet-600 dark:text-violet-300"
                    : "border-slate-900 bg-slate-900 text-white hover:bg-slate-800 dark:border-sky-500 dark:bg-sky-500 dark:text-slate-950"
                }`}
                aria-label="Écouter la phrase"
              >
                <Volume2 className="size-10" aria-hidden="true" />
              </button>

              <p className="text-xs text-muted">
                Mode Écoute seule — appuie sur{" "}
                <kbd className="rounded border border-border px-1">A</kbd> ou
                touche l&apos;icône pour réécouter
              </p>

              {audioWarning && (
                <div className="max-w-md space-y-2 rounded-xl border border-amber-300/70 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/35 dark:text-amber-200">
                  <p>{audioWarning}</p>
                  <button
                    type="button"
                    onClick={() => playAudio(card.targetWord, false, true)}
                    className="inline-flex items-center gap-1 rounded-md border border-amber-500/40 bg-surface px-2.5 py-1 font-medium text-foreground hover:bg-surface-muted"
                  >
                    <Volume2 className="size-3.5" aria-hidden="true" />
                    <span>Essayer l&apos;audio natif du mot cible</span>
                  </button>
                </div>
              )}

              {revealed && (
                <p
                  lang="zh-Hans"
                  className="zh-text mt-2 max-w-xl text-2xl font-medium leading-[2] text-foreground sm:text-3xl"
                >
                  {renderSentenceWithHighlight(card.sentence, card.targetWord)}
                </p>
              )}
            </div>
          )}
        </div>

        {/* BACK AREA — revealed answer with tone-colored Pinyin, English definitions & audio */}
        {revealed && (
          <div className="space-y-4 border-t border-border bg-surface-muted/40 px-5 py-5 sm:px-7">
            {/* Target word + tone-colored Pinyin + audio buttons */}
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-baseline gap-3">
                  <span
                    lang="zh-Hans"
                    className="zh-text text-3xl font-bold leading-none"
                  >
                    {card.targetWord}
                  </span>
                  <div className="flex flex-wrap gap-1.5 text-xl font-semibold">
                    {displayedSyllables.map((syl, idx) => (
                      <span
                        key={`${syl.syllable}-${idx}`}
                        className={
                          toneColorsEnabled ? toneClassName(syl.tone) : ""
                        }
                      >
                        {syl.syllable}
                      </span>
                    ))}
                  </div>
                </div>

                {(freqBadge.freqLabel ||
                  freqBadge.hskLabel ||
                  (dictEntry?.pos && dictEntry.pos.length > 0)) && (
                  <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
                    {freqBadge.freqLabel && (
                      <span className="rounded-md bg-sky-500/12 px-2 py-0.5 font-medium text-sky-700 dark:text-sky-300">
                        {freqBadge.freqLabel}
                      </span>
                    )}
                    {freqBadge.hskLabel && (
                      <span className="rounded-md bg-violet-500/12 px-2 py-0.5 font-medium text-violet-700 dark:text-violet-300">
                        {freqBadge.hskLabel}
                      </span>
                    )}
                    {dictEntry?.pos?.map((posTag) => (
                      <span
                        key={posTag}
                        className="rounded-md bg-surface px-2 py-0.5 font-medium text-muted border border-border"
                      >
                        {posTag}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => playAudio(card.targetWord, false, true)}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 text-xs font-medium text-muted hover:text-foreground"
                  title="Écouter le mot (w)"
                >
                  <Volume2 className="size-3.5" aria-hidden="true" />
                  <span>Mot</span>
                </button>
                <button
                  type="button"
                  onClick={() => playAudio(card.sentence, true, true)}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 text-xs font-medium text-muted hover:text-foreground"
                  title="Écouter la phrase (a)"
                >
                  <Volume2 className="size-3.5" aria-hidden="true" />
                  <span>Phrase</span>
                </button>
              </div>
            </div>

            {card.cardMode === "reading" && audioWarning && (
              <p className="rounded-lg border border-amber-300/70 bg-amber-50/70 px-3 py-2 text-xs text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/35 dark:text-amber-200">
                {audioWarning}
              </p>
            )}

            {/* English definitions */}
            {dictEntry ? (
              <div className="space-y-2">
                {dictEntry.readings.length === 1 &&
                dictEntry.kaikkiDefs &&
                dictEntry.kaikkiDefs.length > 0 ? (
                  <>
                    {/* Single-reading word: Wiktionary primary + CC-CEDICT collapsed */}
                    <div className="rounded-xl border border-border bg-surface p-3">
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <div className="flex flex-wrap gap-1 text-xs font-semibold">
                          {parseMarkedPinyin(
                            dictEntry.readings[0].pinyinNumbered
                          ).map((s, idx) => (
                            <span
                              key={`${s.syllable}-${idx}`}
                              className={
                                toneColorsEnabled ? toneClassName(s.tone) : ""
                              }
                            >
                              {s.syllable}
                            </span>
                          ))}
                        </div>
                        <span className="text-[10px] font-medium uppercase tracking-wider text-muted">
                          Wiktionary
                        </span>
                      </div>
                      <ul className="list-disc space-y-0.5 pl-4 text-sm leading-relaxed text-foreground">
                        {dictEntry.kaikkiDefs.map((def, kIdx) => (
                          <li key={kIdx}>{def}</li>
                        ))}
                      </ul>
                    </div>

                    <details className="rounded-xl border border-border/70 bg-surface/70 px-3 py-2 text-xs">
                      <summary className="cursor-pointer select-none font-medium text-muted hover:text-foreground">
                        Voir CC-CEDICT (
                        {dictEntry.readings[0].definitions.length})
                      </summary>
                      <ul className="mt-1.5 list-disc space-y-0.5 pl-4 leading-relaxed text-foreground/90">
                        {dictEntry.readings[0].definitions.map((def, dIdx) => (
                          <li key={dIdx}>{def}</li>
                        ))}
                      </ul>
                    </details>
                  </>
                ) : (
                  <>
                    {/* Polyphones or words without Kaikki: CC-CEDICT grouped by Pinyin */}
                    {dictEntry.readings.map((reading, rIdx) => {
                      const syls = parseMarkedPinyin(reading.pinyinNumbered);
                      return (
                        <div
                          key={`${reading.pinyinNumbered}-${rIdx}`}
                          className="rounded-xl border border-border bg-surface p-3"
                        >
                          <div className="mb-1 flex flex-wrap gap-1 text-xs font-semibold">
                            {syls.map((s, idx) => (
                              <span
                                key={`${s.syllable}-${idx}`}
                                className={
                                  toneColorsEnabled ? toneClassName(s.tone) : ""
                                }
                              >
                                {s.syllable}
                              </span>
                            ))}
                          </div>
                          <ul className="list-disc space-y-0.5 pl-4 text-sm leading-relaxed text-foreground">
                            {reading.definitions.map((def, dIdx) => (
                              <li key={dIdx}>{def}</li>
                            ))}
                          </ul>
                        </div>
                      );
                    })}

                    {dictEntry.kaikkiDefs &&
                      dictEntry.kaikkiDefs.length > 0 && (
                        <details className="rounded-xl border border-border/70 bg-surface/70 px-3 py-2 text-xs">
                          <summary className="cursor-pointer select-none font-medium text-muted hover:text-foreground">
                            Voir Wiktionary ({dictEntry.kaikkiDefs.length})
                          </summary>
                          <ul className="mt-1.5 list-disc space-y-0.5 pl-4 leading-relaxed text-foreground/90">
                            {dictEntry.kaikkiDefs.map((def, kIdx) => (
                              <li key={kIdx}>{def}</li>
                            ))}
                          </ul>
                        </details>
                      )}
                  </>
                )}
              </div>
            ) : subWordEntries.length > 0 ? (
              <div className="space-y-1.5">
                {subWordEntries.map(({ part, entry }, idx) => {
                  const reading = entry?.readings[0];
                  return (
                    <div
                      key={`${part}-${idx}`}
                      className="rounded-lg border border-border bg-surface px-3 py-2 text-xs"
                    >
                      <strong className="zh-text mr-2 text-sm">{part}</strong>
                      <span className="text-muted">
                        {reading?.definitions.slice(0, 3).join("; ")}
                      </span>
                    </div>
                  );
                })}
              </div>
            ) : null}

            {/* Optional sentence translation & personal note */}
            {card.sentenceTranslation && (
              <div className="rounded-xl border border-border bg-surface px-3.5 py-2.5 text-sm text-foreground">
                <span className="mr-1.5 text-xs font-semibold uppercase tracking-wider text-muted">
                  Traduction :
                </span>
                {card.sentenceTranslation}
              </div>
            )}

            {card.customNote && (
              <div className="rounded-xl border border-amber-300/60 bg-amber-50/60 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200">
                <span className="mr-1.5 font-semibold">Note :</span>
                {card.customNote}
              </div>
            )}
          </div>
        )}
      </article>

      {/* Thumb-friendly Sticky Bottom Controls */}
      <div className="sticky bottom-0 z-20 -mx-4 border-t border-border bg-background/95 px-4 py-3 backdrop-blur-sm sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:p-0">
        {!revealed ? (
          <button
            type="button"
            onClick={() => setRevealed(true)}
            className="inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-slate-900 px-5 text-base font-semibold text-white shadow-sm transition hover:bg-slate-800 active:scale-[0.99] dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400"
          >
            <Eye className="size-5" aria-hidden="true" />
            <span>Afficher la réponse</span>
            <kbd className="hidden rounded border border-white/25 px-1.5 py-0.5 text-xs font-normal sm:inline dark:border-slate-950/30">
              Espace
            </kbd>
          </button>
        ) : (
          <div
            className="grid grid-cols-4 gap-2"
            role="group"
            aria-label="Évaluer la mémorisation"
          >
            {RATING_BUTTONS.map((btn) => {
              const ivl = previews[btn.rating]
                ? formatIntervalLabel(previews[btn.rating].intervalMs)
                : "—";
              return (
                <button
                  key={btn.rating}
                  type="button"
                  disabled={submitting}
                  onClick={() => handleSubmitRating(btn.rating)}
                  className={`flex min-h-16 flex-col items-center justify-center rounded-2xl border px-1.5 py-2 transition active:scale-[0.98] disabled:opacity-55 ${btn.className}`}
                >
                  <span className="text-xs font-bold sm:text-sm">
                    {submitting ? (
                      <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    ) : (
                      btn.label
                    )}
                  </span>
                  <span className="mt-0.5 text-[11px] font-medium opacity-85">
                    {ivl}
                  </span>
                  <kbd className="mt-0.5 hidden rounded border border-current/25 px-1 text-[10px] opacity-70 sm:inline">
                    {btn.shortKey}
                  </kbd>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
