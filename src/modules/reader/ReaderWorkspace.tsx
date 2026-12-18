"use client";

import { useMutation, useQuery } from "convex/react";
import { FormEvent, useRef, useState } from "react";
import { api } from "../../../convex/_generated/api";
import { Id } from "../../../convex/_generated/dataModel";
import { loadStarterKit } from "@/core/dict-db";
import { DocumentReader } from "./DocumentReader";
import { useDictReady } from "./useDictReady";
import {
  BookOpen,
  Download,
  Globe,
  Loader2,
  Plus,
  Trash2,
  X,
} from "lucide-react";

const DICT_STAGE_LABELS: Record<string, string> = {
  opening: "Ouverture du cache IndexedDB…",
  fetching: "Chargement du dictionnaire statique (une seule fois par appareil)…",
  indexing: "Construction de l'index des composants Hanzi…",
};

export function ReaderWorkspace() {
  const { ready: dictsReady, stage: dictStage, error: dictError } =
    useDictReady();
  const documents = useQuery(api.documents.listMineAndShared);
  const terms = useQuery(api.terms.listMine);
  const settings = useQuery(api.settings.getMine);

  const createDocument = useMutation(api.documents.create);
  const removeDocument = useMutation(api.documents.remove);
  const importStarterTerms = useMutation(api.terms.importStarterTerms);
  const importStarterDocuments = useMutation(
    api.documents.importStarterDocuments
  );

  const [selectedDocId, setSelectedDocId] = useState<Id<"documents"> | null>(
    null
  );
  const [importingStarter, setImportingStarter] = useState(false);
  const [starterMsg, setStarterMsg] = useState<string | null>(null);

  // Native <dialog> state for creating a new document
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [isShared, setIsShared] = useState(false);
  const [creating, setCreating] = useState(false);

  const activeDoc =
    selectedDocId && documents
      ? (documents.find((d) => d._id === selectedDocId) ?? null)
      : null;

  async function handleImportStarterKit() {
    setImportingStarter(true);
    setStarterMsg(null);
    try {
      const kit = await loadStarterKit();
      const [docRes, termRes] = await Promise.all([
        importStarterDocuments({ documents: kit.documents }),
        importStarterTerms({ words: kit.hsk1Words, defaultStatus: 1 }),
      ]);
      setStarterMsg(
        `Starter Kit importé : ${docRes.inserted} textes et ${termRes.inserted} mots HSK 1 ajoutés.`
      );
    } catch (err) {
      setStarterMsg(
        err instanceof Error
          ? err.message
          : "Erreur lors de l'import du Starter Kit."
      );
    } finally {
      setImportingStarter(false);
    }
  }

  async function handleCreateDocument(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!title.trim() || !content.trim()) return;
    setCreating(true);
    try {
      const newId = await createDocument({
        title: title.trim(),
        type: "text",
        content: content.trim(),
        isShared,
      });
      setTitle("");
      setContent("");
      setIsShared(false);
      dialogRef.current?.close();
      setSelectedDocId(newId);
    } finally {
      setCreating(false);
    }
  }

  if (dictError) {
    return (
      <div className="mx-auto max-w-2xl p-6">
        <div
          role="alert"
          className="rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
        >
          Erreur de chargement des dictionnaires : {dictError}
        </div>
      </div>
    );
  }

  if (!dictsReady || !documents || !terms) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
        <Loader2 className="size-6 animate-spin text-sky-600" aria-hidden="true" />
        <p className="text-sm font-medium">
          {!dictsReady
            ? (DICT_STAGE_LABELS[dictStage] ?? "Chargement…")
            : "Synchronisation de ta bibliothèque…"}
        </p>
        <p className="text-xs text-muted">
          Dictionnaire CC-CEDICT + Kaikki + SUBTLEX-CH + Make Me a Hanzi en
          local (0 coût Convex)
        </p>
      </div>
    );
  }

  if (activeDoc) {
    return (
      <DocumentReader
        document={activeDoc}
        terms={terms}
        toneColorsEnabled={settings?.toneColorsEnabled ?? true}
        onBack={() => setSelectedDocId(null)}
      />
    );
  }

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 p-5 sm:p-8">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Bibliothèque de lecture
          </h1>
          <p className="mt-1 text-sm text-muted">
            Colle n&apos;importe quel texte en chinois simplifié ou démarre avec
            le Starter Kit A0/A1.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={importingStarter}
            onClick={() => void handleImportStarterKit()}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border bg-surface px-3.5 text-sm font-medium transition hover:bg-surface-muted disabled:opacity-60"
          >
            {importingStarter ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <Download className="size-4" aria-hidden="true" />
            )}
            <span>Importer Starter Kit</span>
          </button>

          <button
            type="button"
            onClick={() => dialogRef.current?.showModal()}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-slate-900 px-4 text-sm font-medium text-white transition hover:bg-slate-800 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400"
          >
            <Plus className="size-4" aria-hidden="true" />
            <span>Nouveau texte</span>
          </button>
        </div>
      </div>

      {starterMsg && (
        <p
          role="status"
          aria-live="polite"
          className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
        >
          {starterMsg}
        </p>
      )}

      {/* Document Grid */}
      {documents.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-surface p-10 text-center">
          <BookOpen
            className="mx-auto mb-3 size-10 text-muted/50"
            aria-hidden="true"
          />
          <h2 className="text-base font-semibold">Aucun texte pour le moment</h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-muted">
            Clique sur <strong>Importer Starter Kit</strong> pour ajouter 4
            courts textes gradués A0/A1 et 150 mots HSK 1, ou crée ton propre
            texte.
          </p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {documents.map((doc) => (
            <div
              key={doc._id}
              className="group flex flex-col justify-between rounded-2xl border border-border bg-surface p-5 transition hover:border-sky-400/70 hover:shadow-xs"
            >
              <div>
                <div className="mb-2 flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedDocId(doc._id)}
                    className="text-left text-base font-semibold hover:text-sky-700 dark:hover:text-sky-300"
                  >
                    {doc.title}
                  </button>

                  {doc.isShared && (
                    <span
                      className="inline-flex shrink-0 items-center gap-1 rounded-md bg-sky-500/12 px-2 py-0.5 text-[11px] font-medium text-sky-700 dark:text-sky-300"
                      title="Document partagé"
                    >
                      <Globe className="size-3" aria-hidden="true" />
                      <span>Partagé</span>
                    </span>
                  )}
                </div>

                <p
                  lang="zh-Hans"
                  className="line-clamp-2 text-sm leading-relaxed text-muted"
                >
                  {doc.content}
                </p>
              </div>

              <div className="mt-4 flex items-center justify-between gap-2 border-t border-border pt-3 text-xs">
                <div className="flex items-center gap-2 text-muted">
                  <span className="rounded bg-surface-muted px-2 py-0.5 font-medium uppercase">
                    {doc.type}
                  </span>
                  {doc.knownRatio !== undefined && (
                    <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                      {Math.round(doc.knownRatio * 100)}% connu
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSelectedDocId(doc._id)}
                    className="rounded-lg bg-surface-muted px-3 py-1.5 font-medium text-foreground transition hover:bg-slate-900 hover:text-white dark:hover:bg-sky-500 dark:hover:text-slate-950"
                  >
                    Lire
                  </button>
                  {doc.isOwner && (
                    <button
                      type="button"
                      onClick={() => void removeDocument({ id: doc._id })}
                      className="grid size-8 place-items-center rounded-lg text-muted hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                      aria-label={`Supprimer ${doc.title}`}
                    >
                      <Trash2 className="size-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Native <dialog> for New Document */}
      <dialog
        ref={dialogRef}
        aria-labelledby="new-doc-title"
        className="m-auto w-[min(92vw,36rem)] rounded-2xl border border-border bg-surface p-0 text-foreground shadow-2xl backdrop:bg-black/45 backdrop:backdrop-blur-[2px]"
      >
        <div className="flex items-center justify-between border-b border-border px-6 py-4">
          <h2 id="new-doc-title" className="text-lg font-semibold">
            Ajouter un texte en chinois
          </h2>
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            className="grid size-8 place-items-center rounded-lg text-muted hover:bg-surface-muted"
            aria-label="Fermer"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleCreateDocument} className="space-y-4 p-6">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="doc-title-input" className="text-sm font-medium">
              Titre
            </label>
            <input
              id="doc-title-input"
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="ex: Dialogue au restaurant"
              className="min-h-10 rounded-lg border border-border bg-background px-3 text-sm"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="doc-content-input" className="text-sm font-medium">
              Texte (caractères simplifiés)
            </label>
            <textarea
              id="doc-content-input"
              required
              rows={7}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Colle ton texte chinois ici…"
              className="rounded-lg border border-border bg-background p-3 text-base leading-relaxed"
            />
          </div>

          <label className="flex items-center gap-2 text-sm text-muted">
            <input
              type="checkbox"
              checked={isShared}
              onChange={(e) => setIsShared(e.target.checked)}
              className="size-4 rounded border-border"
            />
            <span>Partager en lecture seule avec les autres utilisateurs</span>
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              className="min-h-10 rounded-lg border border-border px-4 text-sm font-medium text-muted hover:bg-surface-muted"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={creating}
              className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-slate-900 px-4 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60 dark:bg-sky-500 dark:text-slate-950"
            >
              {creating && (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              )}
              <span>Créer et lire</span>
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
