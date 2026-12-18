"use client";

import { useEffect, useState } from "react";
import { ensureDictsLoaded, isDictsLoaded } from "@/core/dict-db";

export type DictStage = "opening" | "fetching" | "indexing" | "ready" | "error";

export function useDictReady() {
  const [stage, setStage] = useState<DictStage>(() =>
    isDictsLoaded() ? "ready" : "opening"
  );
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isDictsLoaded()) {
      return;
    }

    let cancelled = false;
    ensureDictsLoaded((nextStage) => {
      if (!cancelled) setStage(nextStage);
    })
      .then(() => {
        if (!cancelled) setStage("ready");
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setStage("error");
          setError(
            err instanceof Error
              ? err.message
              : "Impossible de charger les dictionnaires statiques."
          );
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  return {
    ready: stage === "ready",
    stage,
    error,
  };
}
