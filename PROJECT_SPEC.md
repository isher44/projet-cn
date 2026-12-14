# Projet : App personnelle d'apprentissage du chinois mandarin (PWA)

> **Usage :** Document de référence (Single Source of Truth) pour le développement dans Antigravity. Il définit la vision pédagogique, l'architecture technique, les contraintes free-tier, le schéma Convex et le plan d'exécution par sprints.

---

## 1. Contexte & Vision Produit

### Objectif
Construire *from scratch* une application personnelle (1 à ~5 utilisateurs, utilisée seul 99 % du temps, non commerciale, budget visé **0 € / quasi nul**) centralisant l'apprentissage du **chinois mandarin (caractères simplifiés)**.

### Profil de l'utilisateur
- **Niveau initial :** Débutant avec premières bases (connaît le principe des tons, quelques mots/caractères de base, oreille légèrement habituée).
- **Langues :** Français (natif), Anglais (courant → **définitions dictionnaire en anglais**), bases en Russe et Espagnol.
- **Intérêts :** Culture chinoise, notamment **films et séries** (feature d'import `.srt` et mode *Pre-Watch*).
- **Usage appareils :** Temps majoritaire sur **PC** (lecture longue, gestion, `.srt`) ; fréquence ~50/50 avec le **téléphone** utilisé surtout pour les **révisions SRS** au pouce. Connexion réseau disponible en quasi permanence (*online-first*).

### Ordre de priorité pédagogique (dictant toute l'UX)
1. **Compréhension écrite (Priorité #1)** : Input compréhensible ($i+1$) à haut volume, reconnaissance visuelle des caractères par composants phono-sémantiques (**PAS d'écriture manuscrite obligatoire**), Pinyin masqué par défaut.
2. **Compréhension orale (Priorité #2)** : Paires de tons sur vraies voix humaines, cartes SRS en mode **Écoute seule** en plus du mode Lecture, surlignage **Karaoké synchronisé** sur audio TTS, et vraies voix natives (films `.srt`, YouTube).
3. **Expression orale & écrite (Priorités #3–4)** : Activées dans un second temps (clavier Pinyin, journal corrigé par IA, shadowing, jeux de rôle bridés).

### Principes UX clés (inspirés de Lute v3 + Du Chinese + Migaku)
- Statut visuel par mot/terme : **`-1` (ignoré), `0` (inconnu), `1..4` (apprentissage), `5` (connu)**, coloré dynamiquement dans tous les textes.
- **Sélection manuelle multi-caractères** pour fusionner ou corriger le segmenteur (ex: `不好意思`).
- **Badges de fréquence (`SUBTLEX-CH` + `HSK`)** pour prioriser les mots à miner.
- **Réseau associatif & Familles de composants Hanzi** : voir les autres mots connus contenant un caractère donné, et explorer toute la famille de caractères partageant un même composant/radical.
- **Coloration discrète des tons** sur le Pinyin (uniquement dans le panneau dictionnaire et au verso des cartes).
- **Mode « Sentence X-Ray » à la demande** : alignement syntaxique par codes couleur + survol synchronisé (*Hover-to-Link*) entre la phrase chinoise et sa traduction.
- **Raccourcis clavier (PC)** : `←`/`→`, `0`–`5`, `s` (créer carte), `a` (audio), `x` (Sentence X-Ray) dans le lecteur ; `Espace` + `1`–`4` dans le SRS.

---

## 2. Stack Technique & Contraintes Free Tier

- **Frontend / App :** **Next.js (App Router, TypeScript strict, Tailwind CSS)** configuré en **PWA** (*online-first*).
- **Backend & DB temps réel :** **Convex** (TypeScript end-to-end, synchro temps réel PC ↔ Mobile, Node.js actions, File Storage).
- **Hébergement :** **Vercel** (Hobby Free Tier — 100 Go/mois).
- **Auth :** Convex Auth ou Clerk (free tier).

### ⚠️ CONTRAINTE ARCHITECTURALE CRITIQUE (Free Tier Convex)
Convex gratuit = 0,5 Go stockage DB + 1 Go I/O DB/mois.
- **INTERDICTION STRICTE** de stocker les dictionnaires statiques dans Convex.
- **SPLIT OBLIGATOIRE :**
  1. **Convex DB** = **Données dynamiques uniquement** (`terms`, `cards`, `reviewLogs`, `documents`, `sentenceAnalyses`, `userSettings`).
  2. **Fichiers statiques JSON (`public/data/`) + IndexedDB navigateur** = **Dictionnaires & kit de démarrage en lecture seule**, téléchargés une seule fois par appareil (versionnés via `DICT_VERSION`) → lookup en **0 ms** et **0 coût Convex**.

---

## 3. Briques Open Source, Données & Services

| Brique | Choix technique | Détails d'implémentation |
| :--- | :--- | :--- |
| **Dictionnaire + Fréquence** | **CC-CEDICT** + **SUBTLEX-CH** + **HSK 1–6** (Sprint 1) → enrichi par **Kaikki.org** Wiktionary mandarin filtré (Sprint 2) | Compilé via `scripts/build-dicts.ts` en `public/data/dict-zh.json` (~3–5 Mo gzippé max). Chaque entrée inclut `freqRank` (SUBTLEX-CH) et `hskLevel` si présent. |
| **Décomposition Hanzi** | **Make Me a Hanzi** (`dictionary.txt` uniquement) | Compilé en `public/data/hanzi-meta.json` (~400 Ko gzippé) + index inversé des composants (généré en local ou au chargement IndexedDB) pour les familles de caractères. **Exclure `graphics.txt`**. |
| **Kit de démarrage** | `public/data/starter-kit.json` | Pack HSK 1 (~150 mots essentiels) + 3 à 5 courts textes gradués A0/A1 importables en 1 clic dans Convex. |
| **Segmentation ZH** | `Intl.Segmenter('zh-CN', { granularity: 'word' })` | Isolé dans `src/core/nlp-zh.ts`. |
| **Pinyin & Polyphonie** | **`pinyin-pro`** (npm) | Pinyin contextuel + détection polyphonie → badge discret dans le panneau latéral avec lectures alternatives + surcharge manuelle. |
| **Moteur SRS** | **`ts-fsrs`** (MIT, FSRS-6/7) | **Isolé derrière `IScheduler`** pour rester compatible avec un futur scheduler neuronal (**RWKV-SRS**). |
| **Audio Phase 0 (Tons)** | **`audio-cmn`** (GitHub, CC BY-SA) | Vraies voix humaines natives pour les paires de tons. |
| **Audio TTS + Karaoké** | **Azure AI Speech (Tier gratuit F0)** | 500k caractères neuronaux/mois gratuits (~250k chinois) via Convex Action. Capturer les événements **`WordBoundary`** (`offsetMs`, `durationMs`, `text`) pour le surlignage karaoké synchronisé. Cache audio dans Convex File Storage. |
| **LLM (IA)** | Wrapper agnostique (format OpenAI-compatible) | Switchable par env var : **Gemini Free Tier**, **DeepSeek**, **Qwen**, ou **Ollama local**. Utilise le mode **JSON Structuré** pour *Sentence X-Ray*. |

---

## 4. Architecture Modulaire (Core + Feature Modules)

```text
/scripts
 └── build-dicts.ts          # Script local : génère dict-zh.json (CC-CEDICT+SUBTLEX+HSK[+Kaikki]) & hanzi-meta.json

/public
 ├── manifest.json           # Config PWA + icônes
 └── data/
     ├── dict-zh.json        # Dictionnaire + freqRank + hskLevel
     ├── hanzi-meta.json     # Make Me a Hanzi (composants, radical, étymologie)
     └── starter-kit.json    # Pack HSK 1 + mini-textes A0/A1

/convex
 ├── schema.ts               # Schéma des 6 tables (section 5)
 ├── terms.ts                # CRUD vocabulaire (statuts -1, 0..5) + import starter-kit
 ├── srs.ts                  # Révisions (appelle IScheduler + append reviewLogs + sync terms)
 ├── documents.ts            # Textes, histoires IA, scripts .srt / YouTube (+ partage isShared)
 ├── analyses.ts             # Cache Convex des analyses Sentence X-Ray
 └── ai.ts                   # Actions Node.js : LLM (i+1, X-Ray, nuance) + TTS Azure (audio + WordBoundary)

/src/core                    # Socle stable indépendant des écrans UI
 ├── dict-db.ts              # Chargement JSON -> IndexedDB + lookup(word) / lookupChar(char) / lookupComponent(comp)
 ├── nlp-zh.ts               # tokenize(text) + pinyin-pro (polyphonie, coloration des tons)
 └── scheduler/
     ├── types.ts            # Interface IScheduler (future-proof RWKV-SRS)
     └── fsrs-scheduler.ts   # Implémentation ts-fsrs

/src/modules                 # Modules UI indépendants
 ├── reader/                 # PC-first (sidebar droite + raccourcis) + bottom sheet mobile + Karaoké + Sentence X-Ray + Familles Hanzi
 ├── srs/                    # Mobile-first au pouce + raccourcis PC + modes Reading & Listening
 ├── tone-trainer/           # Drill auditif de paires de tons (audio-cmn)
 ├── ai-studio/              # Générateur i+1 (avec vérif auto % connu) + nuance contextuelle
 ├── media/                  # Import .srt films (Pre-Watch + projection couverture + lecteur) + YouTube IFrame
 ├── stats/                  # Heatmap, courbe mots/Hanzi uniques, rétention FSRS, export JSON/CSV
 └── output/                 # (Plus tard) Journal quotidien + jeux de rôle bridés IA
```

---

## 5. Schéma de Base de Données Convex (`convex/schema.ts`)

> **Exigence *Future-Proof RWKV-SRS* :** `reviewLogs` est **strictement immuable (*append-only*)** et capture `cardId`, `termId`, `cardMode`, `sourceType`, `rating`, `reviewedAt` (ms) et `durationMs`.

```ts
import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  // 1. Graphe de vocabulaire (Lute v3 style)
  terms: defineTable({
    userId: v.string(),
    word: v.string(),                      // Caractères simplifiés (ex: "喜欢")
    customPinyin: v.optional(v.string()),  // Surcharge manuelle si polyphone
    // -1: ignoré, 0: inconnu, 1..4: en apprentissage, 5: connu
    status: v.number(),
    customNote: v.optional(v.string()),    // Note perso ou nuance IA sauvegardée
    updatedAt: v.number(),
  })
    .index("by_user_word", ["userId", "word"])
    .index("by_user_status", ["userId", "status"]),

  // 2. Cartes SRS (phrases minées en contexte, pilotées par IScheduler)
  cards: defineTable({
    userId: v.string(),
    termId: v.id("terms"),                 // Relie les cartes sœurs
    targetWord: v.string(),
    cardMode: v.string(),                  // "reading" (Hanzi recto) | "listening" (Audio seul recto)
    sentence: v.string(),
    sentenceTranslation: v.optional(v.string()),
    sourceType: v.string(),                // "reader" | "ai_story" | "srt" | "youtube" | "starter"
    sourceDocId: v.optional(v.id("documents")),
    audioStorageId: v.optional(v.id("_storage")),

    // État scheduler (compatible ts-fsrs)
    schedulerName: v.string(),             // "fsrs"
    due: v.number(),
    stability: v.number(),
    difficulty: v.number(),
    elapsedDays: v.number(),
    scheduledDays: v.number(),
    reps: v.number(),
    lapses: v.number(),
    state: v.number(),                     // 0: New, 1: Learning, 2: Review, 3: Relearning
    lastReview: v.optional(v.number()),
  })
    .index("by_user_due", ["userId", "due"])
    .index("by_user_term", ["userId", "termId"]),

  // 3. Journal immuable de révisions (append-only : stats, export, compatibilité RWKV)
  reviewLogs: defineTable({
    userId: v.string(),
    cardId: v.id("cards"),
    termId: v.id("terms"),
    cardMode: v.string(),                  // "reading" | "listening"
    sourceType: v.string(),
    rating: v.number(),                    // 1: Again, 2: Hard, 3: Good, 4: Easy
    reviewedAt: v.number(),                // Timestamp ms exact
    durationMs: v.number(),                // Temps de réponse en ms (plafonné à 60 000 ms)
    scheduledDaysBefore: v.number(),
    stateBefore: v.number(),
  })
    .index("by_user_reviewedAt", ["userId", "reviewedAt"])
    .index("by_card", ["cardId"]),

  // 4. Documents de lecture, histoires IA, scripts .srt ou YouTube
  documents: defineTable({
    userId: v.string(),
    title: v.string(),
    type: v.string(),                      // "text" | "ai_story" | "srt" | "youtube" | "starter"
    sourceUrl: v.optional(v.string()),
    content: v.string(),                   // Texte brut ou JSON horodaté (.srt)
    knownRatio: v.optional(v.number()),    // Cache du % de mots connus (0..1)
    isShared: v.optional(v.boolean()),     // Visible par les autres utilisateurs si true
    audioStorageId: v.optional(v.id("_storage")),
    // Timestamps Azure WordBoundary sérialisés pour le surlignage Karaoké :
    // Array<{ offsetMs: number; durationMs: number; text: string }>
    audioWordBoundaries: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_user_created", ["userId", "createdAt"])
    .index("by_shared", ["isShared", "createdAt"]),

  // 5. Cache partagé des analyses syntaxiques "Sentence X-Ray" (évite de payer 2x pour la même phrase)
  sentenceAnalyses: defineTable({
    sentenceHash: v.string(),              // Hash SHA-256 ou normalisé de la phrase chinoise
    sentence: v.string(),
    translation: v.string(),
    chunks: v.array(
      v.object({
        id: v.number(),
        zh: v.string(),
        // "subject" | "time" | "location" | "verb" | "particle" | "object" | "modifier" | "other"
        role: v.string(),
        translatedText: v.string(),
        grammarNote: v.optional(v.string()),
      })
    ),
    createdAt: v.number(),
  }).index("by_hash", ["sentenceHash"]),

  // 6. Préférences utilisateur
  userSettings: defineTable({
    userId: v.string(),
    hskLevel: v.number(),                  // 1..6
    dailyNewCardsLimit: v.number(),        // Recommandé : 10..15
    showPinyinMode: v.string(),            // "never" (défaut) | "unknown_only" | "always"
    toneColorsEnabled: v.optional(v.boolean()), // Défaut : true (uniquement panneau/verso)
    preferredVoice: v.optional(v.string()),
  }).index("by_user", ["userId"]),
});
```

---

## 6. Feuille de Route par Sprints

> **Cadence :** **1 Sprint = 1 session de vibecoding de 1 à 2 heures.** Conserver ce découpage incrémental pour valider le build, superviser l'architecture et tester l'UX réelle entre chaque sprint.

### Sprint 1 — Socle + Dictionnaire/Fréquence + Lecteur + Starter Kit + Tone Trainer
- Setup Next.js (App Router, TS strict, Tailwind) + Convex + Auth + `manifest.json` PWA.
- Écrire `scripts/build-dicts.ts` : CC-CEDICT + SUBTLEX-CH (`freqRank`) + HSK 1–6 (`hskLevel`) + Make Me a Hanzi (`dictionary.txt`) → `public/data/dict-zh.json` & `hanzi-meta.json`.
- Créer `public/data/starter-kit.json` (mots HSK 1 + 3–5 courts textes A0/A1) avec import en 1 clic.
- Implémenter `src/core/dict-db.ts` (IndexedDB + index inversé des composants) et `src/core/nlp-zh.ts` (`Intl.Segmenter`, `pinyin-pro`, détection polyphonie, coloration tons).
- Déployer `convex/schema.ts`, `convex/terms.ts`, `convex/documents.ts` (incluant `isShared`).
- Construire **`src/modules/reader/`** (PC-first sidebar droite + bottom sheet mobile) :
  - Coloration par statut (`0..5`), sélection manuelle multi-caractères, raccourcis clavier (`←`/`→`, `0`–`5`, `s`, `a`, `x`).
  - Panneau latéral : définitions, badge fréquence (`Top 500 • HSK 1`), Pinyin coloré par ton + badge polyphone, décomposition Hanzi, **réseau associatif (« Tes mots connus contenant ce caractère »)** et **vue « Familles de composants »** (cliquer un composant comme `青` affiche `清, 请, 情, 晴, 精` colorés selon ton statut).
  - Mini-header stats : mots connus + **compteur de Hanzi uniques connus** + `% connu` du document.
- Construire **`src/modules/tone-trainer/`** (quiz paires de tons avec `audio-cmn`).

### Sprint 2 — Moteur SRS (`ts-fsrs`) Mobile-First + Mode Écoute + Kaikki
- Implémenter `src/core/scheduler/` (`IScheduler` + `FsrsScheduler`) et `convex/srs.ts` (logging `reviewLogs` avec `durationMs` plafonné à 60s).
- Construire **`src/modules/srs/`** (mobile-first au pouce + raccourcis PC `Espace` / `1`–`4`) :
  - Création de carte depuis le lecteur (phrase entière + choix `reading` ou `listening`).
  - Révision mode Lecture (Hanzi seuls au recto) et mode Écoute (Audio seul au recto).
  - Sync auto vers `terms.status`.
- Mettre à jour `scripts/build-dicts.ts` pour fusionner **Kaikki.org** (Wiktionary mandarin filtré) dans `dict-zh.json`.

### Sprint 3 — AI Studio ($i+1$), Karaoké TTS & Sentence X-Ray
- Créer `convex/ai.ts` (wrapper LLM agnostique + Azure AI Speech F0 capturant `WordBoundary` + cache Convex File Storage) et `convex/analyses.ts`.
- **Karaoké TTS synchronisé :** dans `reader/`, surligner en temps réel chaque mot/caractère prononcé grâce à `audioWordBoundaries`, avec clic-pour-rejouer par phrase.
- **« Sentence X-Ray » (alignement syntaxique coloré) :**
  - Déclenché à la demande (`🔍` ou raccourci `x` sur une phrase du lecteur, et disponible au verso des flashcards).
  - Appel LLM en JSON structuré → mis en cache dans `sentenceAnalyses`.
  - Affichage phrase CN (avec toggle Pinyin optionnel) + traduction naturelle, colorés par `role` (Sujet bleu, Temps/Lieu violet, Verbe vert, Particule orange, Objet rose/ambre) + **survol synchronisé (*Hover-to-Link*)** illuminant le bloc traduit correspondant + `grammarNote`.
- **AI Studio (`src/modules/ai-studio/`) :**
  - Bouton **« Nuance dans cette phrase »** dans le lecteur (sauvegardable dans `terms.customNote`).
  - **Générateur d'histoires $i+1$** connecté à `terms` + vérification programmatique du vrai `% de mots connus` + audio TTS Karaoké généré dans la foulée.

### Sprint 4 — Films (`.srt`), YouTube & Dashboard Stats/Export
- Construire **`src/modules/media/`** :
  - **Import `.srt` + Mode « Pre-Watch » :** calcule la couverture actuelle du film + projection (*« Apprends ces 25 mots fréquents pour passer de 68 % à 78 % »*), affiche chaque mot avec sa vraie réplique et son timecode minables en 1 clic avant le film, lecteur de script cliquable + option `isShared`.
  - **Lecteur YouTube IFrame** synchronisé avec transcript/`.srt`.
- Construire **`src/modules/stats/`** :
  - Heatmap quotidienne type GitHub, courbe d'évolution **mots + Hanzi uniques connus**, taux de rétention FSRS réel vs cible, et **export JSON/CSV** en 1 clic (`terms`, `cards`, `reviewLogs`).

---

## 7. Démarrage immédiat dans Antigravity
1. Vérifier l'état du dossier workspace.
2. Présenter un plan d'exécution court et structuré pour le **Sprint 1**.
3. Avancer étape par étape (Setup & Schéma → Script dictionnaires & Starter Kit → Core NLP/IndexedDB → UI Reader & Familles Hanzi → Tone Trainer), en expliquant brièvement les choix techniques clés et en vérifiant `tsc --noEmit` + build à chaque jalon.