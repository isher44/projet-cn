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
- **Raccourcis clavier (PC)** : `←`/`→`/`↑`/`↓`, `0`–`5`, `-`/`i` (ignorer), `s` (créer carte), `a` (audio), `x` (Sentence X-Ray), `Ctrl+Clic` (fusionner) dans le lecteur ; `Espace`, `1`–`4`, `a`/`r` (audio phrase), `w` (audio mot) dans le SRS.

---

## 2. Stack Technique & Contraintes Free Tier

- **Frontend / App :** **Next.js (App Router, TypeScript strict, Tailwind CSS)** configuré en **PWA** (*online-first*).
- **Backend & DB temps réel :** **Convex** (TypeScript end-to-end, synchro temps réel PC ↔ Mobile, Node.js actions, File Storage).
- **Hébergement :** **Vercel** (Hobby Free Tier — 100 Go/mois).
- **Auth :** `@convex-dev/auth` v2 en mode identifiant + mot de passe (10 caractères min, zéro service email/tiers).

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
| **Dictionnaire + Fréquence** | **CC-CEDICT** + **SUBTLEX-CH** + **HSK 1–6** + **Kaikki.org** (Wiktionary mandarin filtré, dédupliqué par sous-gloses) | Compilé via `scripts/build-dicts.ts` en `public/data/dict-zh.json` (`4,38 Mo` gzippé, version `2026.02-v5`, 99 % couverture HSK 1–6). Chaque entrée inclut `freqRank`, `hskLevel`, `pos` et `kaikkiDefs`. Affichage épuré : Wiktionary principal + `<details>` CC-CEDICT sur mono-lectures ; CC-CEDICT par Pinyin + `<details>` Wiktionary sur polyphones. |
| **Décomposition Hanzi** | **Make Me a Hanzi** (`dictionary.txt` uniquement) | Compilé en `public/data/hanzi-meta.json` (`339 Ko` gzippé) + index inversé des composants (généré au chargement IndexedDB) pour les familles de caractères. **Exclure `graphics.txt`**. |
| **Kit de démarrage** | `public/data/starter-kit.json` | Pack HSK 1 (150 mots essentiels) + 4 courts textes gradués A0/A1 importables en 1 clic dans Convex. |
| **Segmentation ZH** | `Intl.Segmenter('zh-CN', { granularity: 'word' })` + raffinement dictionnaire | Isolé dans `src/core/nlp-zh.ts` : priorité aux termes fusionnés par l'utilisateur + redécoupage *longest-match* CC-CEDICT des segments ICU hors dictionnaire. |
| **Pinyin & Polyphonie** | **`pinyin-pro`** (npm) | Pinyin contextuel + détection polyphonie → badge discret dans le panneau latéral avec lectures alternatives + surcharge manuelle. |
| **Moteur SRS** | **`ts-fsrs` v6 (`FSRS-7` *dual-trace*)** | **Isolé derrière `IScheduler`** (`src/core/scheduler/`) pour rester compatible avec un futur scheduler neuronal (**RWKV-SRS**). Partagé de façon synchrone entre Convex et le client. |
| **Audio Phase 0 (Tons & Mots)** | **`audio-cmn`** (`raw.githubusercontent.com`, CC BY-SA) + `src/core/speech.ts` | Vraies voix humaines natives pour les paires de tons (80/80 MP3 vérifiés) et les mots HSK isolés ; fallback Web Speech `zh-CN` avant Azure TTS (Sprint 3). |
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
 ├── speech.ts               # Lecture audio centralisée (Storage URL -> audio-cmn HSK -> Web Speech zh-CN)
 └── scheduler/
     ├── index.ts            # Point d'entrée unique getScheduler()
     ├── types.ts            # Interface IScheduler (future-proof RWKV-SRS)
     └── fsrs-scheduler.ts   # Implémentation ts-fsrs v6 (FSRS-7 dual-trace)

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

    // État scheduler (compatible ts-fsrs v6, FSRS-7 dual-trace)
    schedulerName: v.string(),             // "fsrs-7"
    due: v.number(),
    stability: v.number(),
    stabilityFast: v.optional(v.number()), // Trace rapide FSRS-7
    difficulty: v.number(),
    elapsedDays: v.number(),
    scheduledDays: v.number(),
    reps: v.number(),
    lapses: v.number(),
    state: v.number(),                     // 0: New, 1: Learning, 2: Review, 3: Relearning
    lastReview: v.optional(v.number()),
    learningStep: v.optional(v.number()),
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

### Sprint 1 — Socle + Dictionnaire/Fréquence + Lecteur + Starter Kit + Tone Trainer ✅ *(Terminé & validé)*
- Setup Next.js (App Router, TS strict, Tailwind) + Convex + Auth (`@convex-dev/auth` v2 username/password) + `manifest.json` PWA.
- Écrire `scripts/build-dicts.ts` : CC-CEDICT + SUBTLEX-CH (`freqRank`) + HSK 1–6 (`hskLevel`) + Make Me a Hanzi (`dictionary.txt`) → `public/data/dict-zh.json` & `hanzi-meta.json`.
- Créer `public/data/starter-kit.json` (150 mots HSK 1 + 4 courts textes A0/A1) avec import en 1 clic.
- Implémenter `src/core/dict-db.ts` (IndexedDB + cache-busting par `DICT_VERSION` + index inversé des composants) et `src/core/nlp-zh.ts` (`Intl.Segmenter` raffiné par CC-CEDICT, `pinyin-pro`, détection polyphonie, coloration tons).
- Déployer `convex/schema.ts`, `convex/terms.ts`, `convex/documents.ts` (incluant `isShared`).
- Construire **`src/modules/reader/`** (PC-first sidebar droite + bottom sheet mobile) :
  - Coloration par statut (`0..5`), sélection manuelle multi-caractères (`Ctrl+Clic` ou surlignage), raccourcis clavier (`←`/`→`/`↑`/`↓`, `0`–`5`, `-`/`i`, `s`, `a`, `x`).
  - Panneau latéral : définitions, badge fréquence (`Top 500 • HSK 1`), Pinyin coloré par ton + badge polyphone, décomposition Hanzi, **réseau associatif (« Tes mots connus contenant ce caractère »)** et **vue « Familles de composants »** (cliquer un composant comme `青` affiche `清, 请, 情, 晴, 精` colorés selon ton statut).
  - Mini-header stats : mots connus + **compteur de Hanzi uniques connus** + `% connu` du document.
- Construire **`src/modules/tone-trainer/`** (quiz paires de tons avec `audio-cmn` via `raw.githubusercontent.com` + bouton Passer).

### Sprint 2 — Moteur SRS (`ts-fsrs` / FSRS-7) Mobile-First + Mode Écoute + Kaikki ✅ *(Terminé & validé)*
- Implémenter `src/core/scheduler/` (`IScheduler` + `FsrsScheduler` FSRS-7 *dual-trace* synchrone) et `convex/srs.ts` (logging `reviewLogs` *append-only* avec `durationMs` plafonné à 60 s).
- Construire **`src/modules/srs/`** (mobile-first au pouce + raccourcis PC `Espace` / `1`–`4` / `a` / `w`) :
  - Création de carte depuis le lecteur (`CreateCardDialog`, raccourci `s`, phrase entière + choix `reading`, `listening` ou les deux).
  - Révision mode Lecture (Hanzi seuls au recto) et mode Écoute (Audio seul au recto, prêt pour Azure TTS au Sprint 3 via `src/core/speech.ts`).
  - Sync auto vers `terms.status` + onglet de gestion *Mes cartes* + badge temps réel dans `AppShell`.
- Mettre à jour `scripts/build-dicts.ts` pour fusionner **Kaikki.org** (Wiktionary mandarin filtré + mapping `trad → simp` + déduplication par recouvrement de sous-gloses ≥ 65 %) dans `dict-zh.json` (`2026.02-v5`, `4,38 Mo` gzippé) avec affichage épuré Wiktionary / `<details>` CC-CEDICT.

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

---

## 8. Horizon v3/v4 — Backlog Analytique, Bilans, Pauses & Références

> **Statut :** Parc à idées structuré pour après les Sprints 1–4. **Ne pas implémenter maintenant** (garder le focus sur le MVP), mais conserver ces pistes et la discipline de logging associée pour ne rien bloquer plus tard.

### A. 4 axes prioritaires pour v3/v4

1. **Modèle d'apprenant ouvert (*Open Learner Model* — OLM) & Diagnostic multi-compétences**
   - **Principe (Bull & Kay) :** rendre visible l'état estimé des compétences (pas seulement un % global) pour stimuler la métacognition, tout en évitant la surcharge visuelle (max 4–5 jauges/diagnostics actionnables).
   - **Matrice de confusion des tons (`tone-trainer` + HVPT adaptatif) :** persister `(expectedTonePair, chosenTonePair, speakerId, isCorrect)` afin de détecter les confusions systématiques (typiquement `T2 ↔ T3` ou `T1 ↔ T4` selon la position) et sur-échantillonner automatiquement les paires faibles avec plusieurs voix (*High Variability Phonetic Training*).
   - **Écart Lecture vs Écoute (`srs`) :** croiser rétention et `durationMs` médian par `termId` entre `cardMode: "reading"` et `"listening"` pour repérer les mots reconnus à l'œil mais pas à l'oreille (ou inversement).
   - **Goulots grammaticaux & visuels (`reader` / `X-Ray`) :** compter quels rôles syntaxiques / particules (`把`, `被`, `了`, `得`…) déclenchent le plus `Sentence X-Ray`, et quels composants Hanzi concentrent le plus de `lapses` (faux amis visuels).

2. **Repères objectifs de progression (plutôt qu'une « moyenne d'utilisateurs »)**
   - **Seuils de couverture lexicale (95 % / 98 %)** appliqués au mandarin sur `SUBTLEX-CH` + fréquences caractères :
     - **Caractères uniques :** ~1 500–1 600 pour 95 % de couverture, ~2 300–2 600 pour 98 %.
     - **Mots (oral / films `SUBTLEX-CH`) :** ~6 900–7 000 mots pour 95 %, ~15 000–16 000 pour 98 % (et bien plus sur presse/écrit formel).
   - **Projections personnalisées :** projeter l'atteinte d'un palier HSK ou d'un seuil 90 %/95 % sur un film `.srt` à partir de **sa propre cadence glissante sur 30 jours** et de son évolution personnelle (vitesse de lecture en caractères/min, taux de clics dictionnaire à difficulté égale).

3. **Bilans de calibration périodiques (« effet prof », mensuel ou à la demande)**
   - **Test lexical rapide calibré (inspiré `LexCHI` / `LEXTALE_CH` + IRT/CAT) :** décision lexicale rapide (vrais mots vs pseudo-mots ou QCM adaptatif par tranches de fréquence `SUBTLEX-CH` en 30–40 items, ~5 min) pour estimer la taille réelle du vocabulaire passif indépendamment des cartes SRS.
   - **Test de compréhension « à froid » :** court texte/audio inédit calibré sur le niveau courant, **sans Pinyin ni dictionnaire cliquable**, suivi de 3–5 questions de compréhension + mesure de vitesse de lecture.
   - **Mini-bilan de production (v4) :** 3–5 phrases ou court journal évalués par LLM avec suivi longitudinal des catégories d'erreurs récurrentes.
   - Stockage d'un simple *snapshot* périodique pour tracer une courbe de niveau externe au SRS.

4. **Gestion des pauses (vacances / hiatus) & reprise sans décrochage (*Backlog Recovery*)**
   - **Mode Pause planifiée / *Easy Days* :** coupe les nouvelles cartes en amont, lisse la charge (*load balancing* inspiré `fsrs4anki-helper`) sans « casser » un streak culpabilisant, et évite le *postpone* brutal sur les cartes fragiles à faible stabilité.
   - **Mode Retour de pause :** si inactivité > *N* jours détectée :
     1. Mise en pause auto des nouvelles cartes tant que le backlog > seuil.
     2. **Tri par *Descending Retrievability* (plus haute $R$ d'abord)** : contre-intuitif mais démontré optimal par simulation FSRS pour éviter de s'enliser dans les cartes déjà oubliées pendant que les cartes « encore sauvables » s'effondrent à leur tour.
     3. Lissage du rattrapage sur 5–10 jours + court texte facile de remise en jambe.
   - **Annotation des périodes de pause** dans les stats pour ne pas fausser les moyennes.
   - **Modèle « Charge d'entraînement / Endurance cognitive » (parallèle sport d'endurance) :**
     - **RPE de séance (1–5)** en fin de session (*« Trop facile → Trop lourd »*) + **budget temps / niveau d'énergie du jour** (ex. journée chargée = *Easy Day* à 10 min, pleine forme = séance longue) pour moduler dynamiquement les nouvelles cartes et la charge de révision sans burnout.
     - Suivi d'une « charge cognitive » glissante (volume × difficulté × durée) vs fatigue ressentie pour détecter le surentraînement avant le décrochage.

5. **Veille Scheduler (v3/v4) — RWKV-SRS sous licence MIT**
   - Suivre l'évolution de `JSchoreels/anki-rwkv` (modèles compacts *Small* 331k / *Tiny* 185k, double tête *Curve + Instant*, compression d'état T24 6-bit, campagne de dons pour poids MIT).
   - Aucun impact sur le Sprint 2 : `IScheduler` + `reviewLogs` immuables garantissent déjà la compatibilité future.

### B. Petites précautions à garder en tête dès les Sprints 2–4 (zéro coût maintenant)
- Conserver `reviewLogs` strictement *append-only* avec `cardMode`, `termId`, `durationMs`, `reviewedAt` (déjà acté).
- Quand on persistera plus tard les essais du `tone-trainer`, stocker la paire attendue et la paire choisie (pas uniquement un booléen) → matrice de confusion gratuite.
- Quand on créera `Sentence X-Ray` (Sprint 3), journaliser optionnellement quels `role` / structures sont le plus consultés.

### C. Références & Sources à garder sous la main

- **SRS, Backlog & Modèles de mémoire :**
  - Ye, J., Su, J., & Cao, Y. (2022). *A Stochastic Shortest Path Algorithm for Optimizing Spaced Repetition Scheduling* (SSP-MMC, KDD '22). DOI : https://doi.org/10.1145/3534678.3539081
  - Open Spaced Repetition — *SRS Benchmark* (FSRS-6/7, RWKV-Curve/Instant) : https://github.com/open-spaced-repetition/srs-benchmark
  - Anki-RWKV (modèles *Big/Small/Tiny*, états T24, campagne poids MIT) : https://github.com/JSchoreels/anki-rwkv | https://jschoreels.github.io/anki-rwkv/donations.html
  - FSRS4Anki Helper (*Easy Days*, *Load Balancing*, *Postpone/Advance*) : https://github.com/open-spaced-repetition/fsrs4anki-helper
  - Settles, B., & Meeder, B. (2016). *A Trainable Spaced Repetition Model for Language Learning* (Duolingo HLR, ACL). DOI : https://doi.org/10.18653/v1/P16-1174
- **Tests lexicaux & calibration adaptative (Mandarin / IRT) :**
  - Wen, Y., Qiu, Y., Leong, C. X. R., & van Heuven, W. J. B. (2024). *LexCHI: A quick lexical test for estimating language proficiency in Chinese*. *Behavior Research Methods*, 56(3), 2333–2352. DOI : https://doi.org/10.3758/s13428-023-02151-z
  - Chan, I. L., & Chang, C. B. (2018). *LEXTALE_CH: A quick, character-based proficiency test for Mandarin Chinese*. BUCLD 42, pp. 114–130.
- **Couverture lexicale & corpus Mandarin :**
  - Cai, Q., & Brysbaert, M. (2010). *SUBTLEX-CH: Chinese Word and Character Frequencies Based on Film Subtitles*. *PLOS ONE*. DOI : https://doi.org/10.1371/journal.pone.0010729
  - Pellicer-Sánchez, A., Webb, S., & Wang, A. (2024). *How does lexical coverage affect the processing of L2 texts?* *Applied Linguistics*. DOI : https://doi.org/10.1093/applin/amae062
  - Chen, T., & Zhang, D. (2023). *Lexical ability in L2 Chinese reading comprehension: path analysis comparing higher- and lower-proficiency learners*. *IJBEB*. DOI : https://doi.org/10.1080/13670050.2022.2162332
- **Entraînement tonal adaptatif (HVPT & matrices de confusion) :**
  - Uchihara, T., Karas, M., & Thomson, R. I. (2025). *High variability phonetic training (HVPT): A meta-analysis of L2 perceptual training studies*. *SSLA*. DOI : https://doi.org/10.1017/S0272263125100879
  - Wiener, S., Chan, M. K., & Ito, K. (2020). *Do Explicit Instruction and High Variability Phonetic Training Improve Nonnative Speakers' Mandarin Tone Productions?* *Modern Language Journal*. DOI : https://doi.org/10.1111/modl.12619
  - Wang, Y. (2023). *The Study of Perceptual Training of Chinese Mandarin Tones for Monolingual Speakers of English Using Adaptive Computer Based Training Software*. arXiv : https://arxiv.org/abs/2309.13513
- **Modèles d'apprenant (OLM), Knowledge Tracing & Inspirations produit :**
  - Bull, S., & Kay, J. (2016). *SMILI☺: a Framework for Interfaces to Learning Data in Open Learner Models, Learning Analytics and Related Fields*. *IJAIED*. DOI : https://doi.org/10.1007/s40593-015-0090-8
  - Tang, W., Chen, G., Zu, S., & Luo, J. (2024). *Fair Knowledge Tracing in Second Language Acquisition*. arXiv : https://arxiv.org/abs/2412.18048
  - Duolingo Birdbrain (IRT / modélisation adaptative difficulté ↔ compétence) : https://blog.duolingo.com/learning-how-to-help-you-learn-introducing-birdbrain/
  - Produits à observer : **Migaku** (couverture médias natifs + lookups), **Hack Chinese** (cycle de vie vocabulaire), **Dong Chinese** (input compréhensible + fréquences).
