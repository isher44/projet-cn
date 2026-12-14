import { Doc } from "../../../convex/_generated/dataModel";

export type TermDoc = Doc<"terms">;
export type DocumentItem = Doc<"documents"> & { isOwner: boolean };

export type TermStatus = -1 | 0 | 1 | 2 | 3 | 4 | 5;

export interface StatusMeta {
  value: TermStatus;
  shortLabel: string;
  label: string;
  tokenClass: string;
  pillClass: string;
}

export const STATUS_META: Record<TermStatus, StatusMeta> = {
  [-1]: {
    value: -1,
    shortLabel: "Ign",
    label: "Ignoré",
    tokenClass: "text-muted/80 hover:bg-surface-muted",
    pillClass:
      "border-stone-300 bg-stone-100 text-stone-600 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-300",
  },
  0: {
    value: 0,
    shortLabel: "0",
    label: "Inconnu",
    tokenClass:
      "bg-sky-500/14 border-b-2 border-sky-400/70 hover:bg-sky-500/24 dark:bg-sky-400/15 dark:border-sky-400/60",
    pillClass:
      "border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-700 dark:bg-sky-950/60 dark:text-sky-200",
  },
  1: {
    value: 1,
    shortLabel: "1",
    label: "Nouveau",
    tokenClass:
      "bg-orange-500/18 border-b-2 border-orange-400/80 hover:bg-orange-500/28 dark:bg-orange-500/20",
    pillClass:
      "border-orange-300 bg-orange-50 text-orange-800 dark:border-orange-700 dark:bg-orange-950/60 dark:text-orange-200",
  },
  2: {
    value: 2,
    shortLabel: "2",
    label: "Fragile",
    tokenClass:
      "bg-amber-400/20 border-b-2 border-amber-400/80 hover:bg-amber-400/30 dark:bg-amber-500/18",
    pillClass:
      "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-200",
  },
  3: {
    value: 3,
    shortLabel: "3",
    label: "Familier",
    tokenClass:
      "bg-yellow-300/22 border-b-2 border-yellow-400/70 hover:bg-yellow-300/34 dark:bg-yellow-500/15",
    pillClass:
      "border-yellow-300 bg-yellow-50 text-yellow-800 dark:border-yellow-700 dark:bg-yellow-950/60 dark:text-yellow-200",
  },
  4: {
    value: 4,
    shortLabel: "4",
    label: "Presque",
    tokenClass:
      "bg-emerald-400/14 border-b-2 border-emerald-400/60 hover:bg-emerald-400/24 dark:bg-emerald-500/14",
    pillClass:
      "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-200",
  },
  5: {
    value: 5,
    shortLabel: "5",
    label: "Connu",
    tokenClass: "hover:bg-surface-muted",
    pillClass:
      "border-emerald-400 bg-emerald-600 text-white dark:border-emerald-500 dark:bg-emerald-600 dark:text-white",
  },
};

export function toTermStatus(status?: number): TermStatus {
  if (
    status === -1 ||
    status === 0 ||
    status === 1 ||
    status === 2 ||
    status === 3 ||
    status === 4 ||
    status === 5
  ) {
    return status;
  }
  return 0;
}
