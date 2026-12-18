"use client";

import { useMutation } from "convex/react";
import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../../../convex/_generated/api";
import { Id } from "../../../convex/_generated/dataModel";
import { lookup } from "@/core/dict-db";
import { analyzePinyin, toneClassName } from "@/core/nlp-zh";
import { BookOpen, Headphones, Layers, Loader2, X } from "lucide-react";

export type CardModeChoice = "reading" | "listening" | "both";
export type CardSourceType = "reader" | "ai_story" | "srt" | "youtube" | "starter";

interface CreateCardDialogProps {
  open: boolean;
  word: string;
  initialSentence: string;
  sourceType: CardSourceType;
  sourceDocId?: Id<"documents">;
  existingModes: Array<"reading" | "listening">;
  toneColorsEnabled: boolean;
  onClose: () => void;
  onCreated: (message: string) => void;
}

export function CreateCardDialog({
  open,
  word,
  initialSentence,
  sourceType,
  sourceDocId,
  existingModes,
  toneColorsEnabled,
  onClose,
  onCreated,
}: CreateCardDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const createCards = useMutation(api.srs.createCards);

  const [sentence, setSentence] = useState(initialSentence);
  const [translation, setTranslation] = useState("");
  const [modeChoice, setModeChoice] = useState<CardModeChoice>("reading");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const dictEntry = useMemo(() => lookup(word), [word]);
  const pinyinInfo = useMemo(
    () => analyzePinyin(word, sentence || initialSentence),
    [word, sentence, initialSentence]
  );

  // Sync native <dialog> top-layer modal state
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!sentence.trim()) {
      setError("La phrase en contexte est requise.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const modes: Array<"reading" | "listening"> =
        modeChoice === "both" ? ["reading", "listening"] : [modeChoice];
      const res = await createCards({
        word,
        sentence: sentence.trim(),
        sentenceTranslation: translation.trim() || undefined,
        modes,
        sourceType,
        sourceDocId,
      });

      if (res.createdCount === 0 && res.skippedCount > 0) {
        onCreated(`Carte déjà existante pour « ${word} » avec cette phrase.`);
      } else if (res.createdCount === 2) {
        onCreated(`2 cartes SRS (Lecture + Écoute) créées pour « ${word} ».`);
      } else {
        const modeLabel = modeChoice === "listening" ? "Écoute" : "Lecture";
        onCreated(`Carte SRS (${modeLabel}) créée pour « ${word} ».`);
      }
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Impossible de créer la carte SRS."
      );
    } finally {
      setSubmitting(false);
    }
  }

  const firstGloss = dictEntry?.readings[0]?.definitions.slice(0, 3).join("; ");

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="create-srs-card-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClose={onClose}
      className="m-auto w-[min(92vw,34rem)] rounded-2xl border border-border bg-surface p-0 text-foreground shadow-2xl backdrop:bg-black/45 backdrop:backdrop-blur-[2px]"
    >
      <div className="flex items-center justify-between border-b border-border px-5 py-4">
        <div className="flex items-center gap-2">
          <Layers className="size-4 text-sky-600 dark:text-sky-400" aria-hidden="true" />
          <h1 id="create-srs-card-title" className="text-base font-semibold">
            Créer une carte SRS
          </h1>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="grid size-8 place-items-center rounded-lg text-muted hover:bg-surface-muted hover:text-foreground"
          aria-label="Fermer"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4 p-5">
        {/* Target word summary */}
        <div className="rounded-xl border border-border bg-surface-muted/70 p-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div className="flex flex-wrap items-baseline gap-2.5">
              <span className="zh-text text-2xl font-bold leading-none">
                {word}
              </span>
              <span className="flex gap-1 text-sm font-semibold">
                {pinyinInfo.syllables.map((s, idx) => (
                  <span
                    key={`${s.pinyin}-${idx}`}
                    className={toneColorsEnabled ? toneClassName(s.tone) : ""}
                  >
                    {s.pinyin}
                  </span>
                ))}
              </span>
            </div>
            {existingModes.length > 0 && (
              <span className="rounded-md bg-emerald-500/12 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                Déjà miné :{" "}
                {existingModes
                  .map((m) => (m === "reading" ? "Lecture" : "Écoute"))
                  .join(" + ")}
              </span>
            )}
          </div>
          {firstGloss && (
            <p className="mt-1 text-xs text-muted">{firstGloss}</p>
          )}
        </div>

        {/* Mode selector */}
        <fieldset>
          <legend className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-muted">
            Mode de révision (recto)
          </legend>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                {
                  id: "reading",
                  label: "Lecture",
                  hint: "Hanzi seuls",
                  icon: BookOpen,
                },
                {
                  id: "listening",
                  label: "Écoute",
                  hint: "Audio seul",
                  icon: Headphones,
                },
                {
                  id: "both",
                  label: "Les deux",
                  hint: "2 cartes sœurs",
                  icon: Layers,
                },
              ] as const
            ).map((opt) => {
              const Icon = opt.icon;
              const selected = modeChoice === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setModeChoice(opt.id)}
                  aria-pressed={selected}
                  className={`flex flex-col items-center gap-1 rounded-xl border px-2 py-2.5 text-center transition ${
                    selected
                      ? "border-sky-500 bg-sky-500/12 text-foreground ring-1 ring-sky-500/40"
                      : "border-border bg-background text-muted hover:bg-surface-muted hover:text-foreground"
                  }`}
                >
                  <Icon className="size-4" aria-hidden="true" />
                  <span className="text-xs font-semibold">{opt.label}</span>
                  <span className="text-[10px] opacity-80">{opt.hint}</span>
                </button>
              );
            })}
          </div>
        </fieldset>

        {/* Context sentence */}
        <div className="flex flex-col gap-1.5">
          <label htmlFor="srs-sentence-input" className="text-sm font-medium">
            Phrase en contexte
          </label>
          <textarea
            id="srs-sentence-input"
            required
            rows={3}
            value={sentence}
            onChange={(e) => setSentence(e.target.value)}
            className="zh-text rounded-lg border border-border bg-background p-3 text-base leading-relaxed"
          />
          <p className="text-[11px] text-muted">
            Au recto en mode Lecture, seuls les Hanzi sont affichés (zéro Pinyin).
          </p>
        </div>

        {/* Optional sentence translation */}
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="srs-translation-input"
            className="text-sm font-medium"
          >
            Traduction de la phrase{" "}
            <span className="font-normal text-muted">(optionnel, verso)</span>
          </label>
          <input
            id="srs-translation-input"
            type="text"
            value={translation}
            onChange={(e) => setTranslation(e.target.value)}
            placeholder="ex: Today the weather is very nice."
            className="min-h-10 rounded-lg border border-border bg-background px-3 text-sm"
          />
        </div>

        {error && (
          <p
            role="alert"
            className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
          >
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="min-h-10 rounded-lg border border-border px-4 text-sm font-medium text-muted hover:bg-surface-muted"
          >
            Annuler
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-slate-900 px-4 text-sm font-medium text-white transition hover:bg-slate-800 disabled:opacity-60 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400"
          >
            {submitting && (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            )}
            <span>
              {modeChoice === "both" ? "Créer 2 cartes" : "Créer la carte"}
            </span>
          </button>
        </div>
      </form>
    </dialog>
  );
}
