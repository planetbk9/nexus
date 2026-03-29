/**
 * Post-translation validation module.
 *
 * Compares tone markers between source English text and translated Korean text,
 * flagging segments where formality level or conversational style significantly
 * shifts. This ensures the dubbing pipeline preserves the original tone intent.
 *
 * Validation dimensions:
 * - **Formality shift**: Detects when casual English becomes formal Korean (or vice versa)
 *   by analyzing Korean speech level endings (반말/해요체/합쇼체) vs source formality
 * - **Energy shift**: Detects when excited English becomes flat Korean (or vice versa)
 *   by analyzing exclamation patterns, Korean emphasis markers
 * - **Style consistency**: Detects when colloquial English becomes stiff Korean
 *   by analyzing slang usage, filler words, and natural speech patterns
 */

import type { SegmentTone } from "./tone-analysis";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Severity of a tone drift flag */
export type ToneDriftSeverity = "warning" | "error";

/** Category of tone drift detected */
export type ToneDriftCategory =
  | "formality_shift"
  | "energy_shift"
  | "style_stiffening"
  | "humor_loss";

/**
 * A single tone drift flag for a segment where source and translation
 * tone markers diverge significantly.
 */
export interface ToneDriftFlag {
  /** Index of the flagged segment */
  segmentIndex: number;
  /** Category of the detected drift */
  category: ToneDriftCategory;
  /** Severity: "warning" for moderate drift, "error" for severe mismatch */
  severity: ToneDriftSeverity;
  /** Source English tone attribute value (0–1) */
  sourceValue: number;
  /** Detected Korean tone attribute value (0–1) */
  translatedValue: number;
  /** Absolute drift magnitude */
  drift: number;
  /** Human-readable description of the issue */
  message: string;
}

/**
 * Result of validating translated segments against source tone.
 */
export interface TranslationValidationResult {
  /** Total segments validated */
  totalSegments: number;
  /** Number of segments that passed validation */
  passedSegments: number;
  /** Number of segments flagged with warnings */
  warningCount: number;
  /** Number of segments flagged with errors */
  errorCount: number;
  /** All drift flags, sorted by segment index */
  flags: ToneDriftFlag[];
  /** Overall pass rate (0–1) */
  passRate: number;
  /** Per-segment validation summaries */
  segmentResults: SegmentValidationResult[];
}

/**
 * Validation result for a single segment.
 */
export interface SegmentValidationResult {
  segmentIndex: number;
  /** Whether this segment passed validation */
  passed: boolean;
  /** Detected Korean tone attributes */
  koreanTone: KoreanToneMarkers;
  /** Flags for this segment (empty if passed) */
  flags: ToneDriftFlag[];
}

/**
 * Tone markers detected from Korean text analysis.
 */
export interface KoreanToneMarkers {
  /** Detected formality: 0 = formal (합쇼체), 0.5 = polite (해요체), 1 = casual (반말) */
  formality: number;
  /** Detected energy level: 0 = subdued, 1 = excited */
  energy: number;
  /** Whether colloquial/slang expressions are present */
  hasColloquialisms: boolean;
  /** Whether filler words are present */
  hasFillers: boolean;
  /** Whether humor markers are present */
  hasHumorMarkers: boolean;
  /** Detected speech level based on sentence endings */
  detectedSpeechLevel: "반말" | "해요체" | "합쇼체" | "mixed" | "unknown";
}

// ---------------------------------------------------------------------------
// Constants — thresholds for flagging tone drift
// ---------------------------------------------------------------------------

/** Formality drift threshold for a warning */
const FORMALITY_WARNING_THRESHOLD = 0.35;
/** Formality drift threshold for an error */
const FORMALITY_ERROR_THRESHOLD = 0.55;

/** Energy drift threshold for a warning */
const ENERGY_WARNING_THRESHOLD = 0.4;
/** Energy drift threshold for an error */
const ENERGY_ERROR_THRESHOLD = 0.6;

/** Minimum segment text length to validate (shorter segments are skipped) */
const MIN_VALIDATION_LENGTH = 5;

// ---------------------------------------------------------------------------
// Korean text analysis patterns
// ---------------------------------------------------------------------------

/**
 * Patterns for detecting Korean speech level from sentence endings.
 */
const SPEECH_LEVEL_PATTERNS = {
  /** 합쇼체 (formal deferential) endings */
  hapshoche: [
    /(?:습니다|ㅂ니다|십시오|세요|하십니까|겠습니다|였습니다|됩니다|입니다|합니다|봅니다|줍니다|옵니다|갑니다|냅니다|랍니다|답니다)[\s.,!?]*$/,
    /(?:습니다|ㅂ니다|입니다|합니다)[\s.,!?]*$/,
  ],
  /** 해요체 (polite conversational) endings */
  haeyoche: [
    /(?:에요|예요|이에요|이예요|해요|하죠|거든요|잖아요|네요|군요|나요|래요|대요|줘요|봐요|할게요|할래요|인가요|인데요|거예요)[\s.,!?]*$/,
    /(?:어요|아요|여요|져요|쳐요|셔요|세요|되요|돼요|가요|와요|나요)[\s.,!?]*$/,
  ],
  /** 반말 (casual) endings */
  banmal: [
    /(?:이야|이지|거든|잖아|인데|거야|는데|한데|는 거지|하자|보자|가자|해봐|해라|하지|할게|할래|인 거야)[\s.,!?]*$/,
    /(?:어|아|여|지|래|해|돼|네|군|냐|니|나|가|와|다|야|는걸|인걸|잖아)[\s.,!?]*$/,
    /(?:대박|헐|ㅋㅋ|ㅎㅎ|ㅠㅠ|ㅜㅜ|와|우와|오|음|어)[\s.,!?]*$/,
  ],
};

/**
 * Colloquial/slang expressions in Korean.
 */
const KOREAN_COLLOQUIAL_PATTERNS = [
  /대박/,
  /미쳤/,
  /쩐다/,
  /쩔/,
  /ㅋㅋ/,
  /ㅎㅎ/,
  /헐/,
  /ㄹㅇ/,
  /ㄱㅊ/,
  /ㅇㅇ/,
  /걍/,       // 그냥 shortened
  /그니까/,   // "I know right"
  /진짜/,
  /뭔가/,
  /약간/,
  /엄청/,
  /되게/,
  /겁나/,
  /완전/,
  /존나/,     // very strong slang
  /레알/,     // "real" (slang for "really")
  /꿀잼/,     // "honey fun" = super fun
  /노잼/,     // no fun
];

/**
 * Korean filler words that indicate natural conversational speech.
 */
const KOREAN_FILLER_PATTERNS = [
  /\b어\b/,
  /\b음\b/,
  /\b그\b/,
  /\b아\b/,
  /있잖아/,
  /그러니까/,
  /아니\s/,
  /뭐\s/,
  /그래서\s/,
  /근데/,
  /아 진짜/,
  /에이/,
  /야/,
  /그\s말이/,
];

/**
 * Korean humor/playfulness markers.
 */
const KOREAN_HUMOR_PATTERNS = [
  /ㅋㅋ/,
  /ㅎㅎ/,
  /웃기/,
  /재밌/,
  /웃겨/,
  /빵 터/,
  /ㅋ큐/,
  /농담/,
  /장난/,
  /뻥이/,
  /아 네네/,       // sarcasm
  /오~ 대단/,      // sarcasm
  /말도 안/,       // "no way"
  /미친/,
  /😂|🤣|😄|😆/,
];

/**
 * Korean energy/excitement markers.
 */
const KOREAN_ENERGY_PATTERNS = [
  /[!]{1,}/,           // exclamation marks
  /[?!]{2,}/,          // combined emphasis
  /세상에/,            // "oh my"
  /대박/,
  /미쳤다/,
  /헐/,
  /우와/,
  /와!/,
  /진짜[?!]/,
  /말도 안 돼/,
  /아니 이게/,
  /어머/,
  /오!/,
  /CAPS[A-Z]/,         // (rare in Korean, but included)
];

// ---------------------------------------------------------------------------
// Korean tone analysis
// ---------------------------------------------------------------------------

/**
 * Analyze tone markers in Korean translated text.
 *
 * Examines sentence endings, colloquialisms, fillers, humor markers,
 * and energy indicators to build a tone profile for the Korean text.
 */
export function analyzeKoreanToneMarkers(koreanText: string): KoreanToneMarkers {
  const text = koreanText.trim();

  if (text.length < MIN_VALIDATION_LENGTH) {
    return {
      formality: 0.5,
      energy: 0.5,
      hasColloquialisms: false,
      hasFillers: false,
      hasHumorMarkers: false,
      detectedSpeechLevel: "unknown",
    };
  }

  // --- Detect speech level from sentence endings ---
  const sentences = splitKoreanSentences(text);
  let hapshocheCount = 0;
  let haeyocheCount = 0;
  let banmalCount = 0;

  for (const sentence of sentences) {
    const trimmedSentence = sentence.trim();
    if (trimmedSentence.length < 2) continue;

    if (SPEECH_LEVEL_PATTERNS.hapshoche.some((p) => p.test(trimmedSentence))) {
      hapshocheCount++;
    } else if (SPEECH_LEVEL_PATTERNS.haeyoche.some((p) => p.test(trimmedSentence))) {
      haeyocheCount++;
    } else if (SPEECH_LEVEL_PATTERNS.banmal.some((p) => p.test(trimmedSentence))) {
      banmalCount++;
    }
  }

  const totalSentences = Math.max(hapshocheCount + haeyocheCount + banmalCount, 1);

  // Determine dominant speech level
  let detectedSpeechLevel: KoreanToneMarkers["detectedSpeechLevel"] = "unknown";
  const maxCount = Math.max(hapshocheCount, haeyocheCount, banmalCount);

  if (maxCount === 0) {
    detectedSpeechLevel = "unknown";
  } else if (
    maxCount === hapshocheCount &&
    maxCount === haeyocheCount
  ) {
    detectedSpeechLevel = "mixed";
  } else if (maxCount === hapshocheCount) {
    detectedSpeechLevel = "합쇼체";
  } else if (maxCount === haeyocheCount) {
    detectedSpeechLevel = "해요체";
  } else {
    detectedSpeechLevel = "반말";
  }

  // Compute formality score from speech level distribution
  // 합쇼체 pulls toward 0 (formal), 반말 pulls toward 1 (informal)
  const formality =
    (haeyocheCount * 0.5 + banmalCount * 1.0 + hapshocheCount * 0.0) / totalSentences;

  // --- Colloquialisms ---
  const colloquialMatches = KOREAN_COLLOQUIAL_PATTERNS.filter((p) => p.test(text));
  const hasColloquialisms = colloquialMatches.length >= 1;

  // Adjust formality based on colloquialism density
  const colloquialBoost = Math.min(colloquialMatches.length * 0.05, 0.2);

  // --- Fillers ---
  const fillerMatches = KOREAN_FILLER_PATTERNS.filter((p) => p.test(text));
  const hasFillers = fillerMatches.length >= 1;

  // --- Humor ---
  const humorMatches = KOREAN_HUMOR_PATTERNS.filter((p) => p.test(text));
  const hasHumorMarkers = humorMatches.length >= 1;

  // --- Energy ---
  const energyMatches = KOREAN_ENERGY_PATTERNS.filter((p) => p.test(text));
  const exclamationCount = (text.match(/!/g) || []).length;
  let energy = 0.4;
  energy += Math.min(energyMatches.length * 0.1, 0.35);
  energy += Math.min(exclamationCount * 0.1, 0.25);
  // Fillers and colloquialisms also suggest engaged conversation
  energy += hasFillers ? 0.05 : 0;
  energy += hasColloquialisms ? 0.05 : 0;

  return {
    formality: clamp01(formality + colloquialBoost),
    energy: clamp01(energy),
    hasColloquialisms,
    hasFillers,
    hasHumorMarkers,
    detectedSpeechLevel,
  };
}

// ---------------------------------------------------------------------------
// Comparison and flag generation
// ---------------------------------------------------------------------------

/**
 * Compare source English tone with translated Korean tone markers
 * and generate drift flags for significant mismatches.
 */
function compareSegmentTone(
  segmentIndex: number,
  sourceTone: SegmentTone,
  koreanTone: KoreanToneMarkers,
  sourceText: string,
  koreanText: string,
): ToneDriftFlag[] {
  const flags: ToneDriftFlag[] = [];

  // --- Formality drift ---
  const formalityDrift = Math.abs(sourceTone.formality - koreanTone.formality);

  if (formalityDrift >= FORMALITY_ERROR_THRESHOLD) {
    const direction =
      sourceTone.formality > koreanTone.formality
        ? "casual English → formal Korean"
        : "formal English → casual Korean";
    flags.push({
      segmentIndex,
      category: "formality_shift",
      severity: "error",
      sourceValue: sourceTone.formality,
      translatedValue: koreanTone.formality,
      drift: formalityDrift,
      message:
        `Severe formality shift (${direction}): ` +
        `source=${sourceTone.formalityLabel} (${sourceTone.formality.toFixed(2)}), ` +
        `korean=${koreanTone.detectedSpeechLevel} (${koreanTone.formality.toFixed(2)}), ` +
        `drift=${formalityDrift.toFixed(2)}`,
    });
  } else if (formalityDrift >= FORMALITY_WARNING_THRESHOLD) {
    flags.push({
      segmentIndex,
      category: "formality_shift",
      severity: "warning",
      sourceValue: sourceTone.formality,
      translatedValue: koreanTone.formality,
      drift: formalityDrift,
      message:
        `Formality drift detected: ` +
        `source=${sourceTone.formalityLabel} (${sourceTone.formality.toFixed(2)}), ` +
        `korean=${koreanTone.detectedSpeechLevel} (${koreanTone.formality.toFixed(2)})`,
    });
  }

  // --- Energy drift ---
  const energyDrift = Math.abs(sourceTone.energy - koreanTone.energy);

  if (energyDrift >= ENERGY_ERROR_THRESHOLD) {
    const direction =
      sourceTone.energy > koreanTone.energy
        ? "excited English → flat Korean"
        : "calm English → excited Korean";
    flags.push({
      segmentIndex,
      category: "energy_shift",
      severity: "error",
      sourceValue: sourceTone.energy,
      translatedValue: koreanTone.energy,
      drift: energyDrift,
      message:
        `Severe energy shift (${direction}): ` +
        `source=${sourceTone.energyLabel} (${sourceTone.energy.toFixed(2)}), ` +
        `korean energy=${koreanTone.energy.toFixed(2)}, ` +
        `drift=${energyDrift.toFixed(2)}`,
    });
  } else if (energyDrift >= ENERGY_WARNING_THRESHOLD) {
    flags.push({
      segmentIndex,
      category: "energy_shift",
      severity: "warning",
      sourceValue: sourceTone.energy,
      translatedValue: koreanTone.energy,
      drift: energyDrift,
      message:
        `Energy drift detected: ` +
        `source=${sourceTone.energyLabel} (${sourceTone.energy.toFixed(2)}), ` +
        `korean energy=${koreanTone.energy.toFixed(2)}`,
    });
  }

  // --- Style stiffening ---
  // Informal/casual English should have colloquialisms or fillers in Korean
  if (
    sourceTone.formalityLabel === "informal" &&
    !koreanTone.hasColloquialisms &&
    !koreanTone.hasFillers &&
    koreanText.length >= 15 // Only flag if Korean text is long enough to expect colloquialisms
  ) {
    flags.push({
      segmentIndex,
      category: "style_stiffening",
      severity: "warning",
      sourceValue: sourceTone.formality,
      translatedValue: koreanTone.formality,
      drift: 0,
      message:
        `Casual English source lacks expected Korean colloquialisms/fillers. ` +
        `Source is ${sourceTone.formalityLabel} but Korean has no slang or filler words.`,
    });
  }

  // --- Humor loss ---
  // Source has humor markers but Korean translation has none
  if (
    sourceTone.humorLabel === "humorous" &&
    !koreanTone.hasHumorMarkers &&
    sourceText.length >= 10
  ) {
    flags.push({
      segmentIndex,
      category: "humor_loss",
      severity: "warning",
      sourceValue: sourceTone.humor,
      translatedValue: 0,
      drift: sourceTone.humor,
      message:
        `Humorous source segment may have lost humor in translation. ` +
        `Source humor=${sourceTone.humor.toFixed(2)} (${sourceTone.humorLabel}) ` +
        `but no Korean humor markers detected.`,
    });
  }

  return flags;
}

// ---------------------------------------------------------------------------
// Main validation entry point
// ---------------------------------------------------------------------------

/**
 * Validate translated Korean segments against source English tone analysis.
 *
 * This is the main entry point for post-translation validation. It:
 * 1. Analyzes each Korean translated segment for tone markers
 * 2. Compares each segment's Korean tone against the source English tone
 * 3. Flags segments where formality, energy, or style significantly shifts
 *
 * The result includes per-segment validation details and aggregate statistics.
 * Flagged segments can be re-translated with adjusted prompts if needed.
 *
 * @param sourceTexts - Original English text per segment
 * @param translatedTexts - Translated Korean text per segment (1:1 with sourceTexts)
 * @param sourceTones - Tone analysis results for source segments (1:1 with sourceTexts)
 * @returns TranslationValidationResult with all flags and statistics
 */
export function validateTranslationTone(
  sourceTexts: string[],
  translatedTexts: string[],
  sourceTones: SegmentTone[],
): TranslationValidationResult {
  const count = Math.min(sourceTexts.length, translatedTexts.length, sourceTones.length);

  const allFlags: ToneDriftFlag[] = [];
  const segmentResults: SegmentValidationResult[] = [];

  for (let i = 0; i < count; i++) {
    const sourceText = sourceTexts[i];
    const koreanText = translatedTexts[i];
    const sourceTone = sourceTones[i];

    // Skip very short segments
    if (
      sourceText.trim().length < MIN_VALIDATION_LENGTH ||
      koreanText.trim().length < MIN_VALIDATION_LENGTH
    ) {
      segmentResults.push({
        segmentIndex: i,
        passed: true,
        koreanTone: {
          formality: 0.5,
          energy: 0.5,
          hasColloquialisms: false,
          hasFillers: false,
          hasHumorMarkers: false,
          detectedSpeechLevel: "unknown",
        },
        flags: [],
      });
      continue;
    }

    // Analyze Korean text tone markers
    const koreanTone = analyzeKoreanToneMarkers(koreanText);

    // Compare and generate flags
    const flags = compareSegmentTone(i, sourceTone, koreanTone, sourceText, koreanText);

    allFlags.push(...flags);
    segmentResults.push({
      segmentIndex: i,
      passed: flags.length === 0,
      koreanTone,
      flags,
    });
  }

  // Sort flags by segment index
  allFlags.sort((a, b) => a.segmentIndex - b.segmentIndex);

  const warningCount = allFlags.filter((f) => f.severity === "warning").length;
  const errorCount = allFlags.filter((f) => f.severity === "error").length;
  const passedSegments = segmentResults.filter((r) => r.passed).length;

  const result: TranslationValidationResult = {
    totalSegments: count,
    passedSegments,
    warningCount,
    errorCount,
    flags: allFlags,
    passRate: count > 0 ? passedSegments / count : 1,
    segmentResults,
  };

  // Log summary
  console.log(
    `[translation-validator] Validated ${count} segments: ` +
      `${passedSegments} passed, ${warningCount} warnings, ${errorCount} errors ` +
      `(pass rate: ${(result.passRate * 100).toFixed(1)}%)`,
  );

  // Log error-severity flags
  for (const flag of allFlags.filter((f) => f.severity === "error")) {
    console.warn(`[translation-validator] ERROR seg[${flag.segmentIndex}]: ${flag.message}`);
  }

  return result;
}

/**
 * Get segments that need re-translation due to severe tone drift.
 *
 * Returns indices of segments flagged with "error" severity,
 * which should be re-translated with adjusted prompts emphasizing
 * tone preservation.
 */
export function getSegmentsNeedingRetranslation(
  result: TranslationValidationResult,
): number[] {
  const errorSegments = new Set<number>();
  for (const flag of result.flags) {
    if (flag.severity === "error") {
      errorSegments.add(flag.segmentIndex);
    }
  }
  return Array.from(errorSegments).sort((a, b) => a - b);
}

/**
 * Build a tone-correction instruction for re-translating flagged segments.
 *
 * Generates a specific prompt instruction based on the drift flags to guide
 * the translation model toward preserving the original tone.
 */
export function buildToneCorrectionInstruction(
  flags: ToneDriftFlag[],
): string {
  if (flags.length === 0) return "";

  const instructions: string[] = [
    "⚠️ TONE CORRECTION REQUIRED: The previous translation had tone drift issues. Please pay special attention to:",
  ];

  const categories = new Set(flags.map((f) => f.category));

  if (categories.has("formality_shift")) {
    const formalityFlags = flags.filter((f) => f.category === "formality_shift");
    const avgSourceFormality =
      formalityFlags.reduce((sum, f) => sum + f.sourceValue, 0) / formalityFlags.length;

    if (avgSourceFormality > 0.6) {
      instructions.push(
        "- Use MORE casual/informal Korean (반말 or casual 해요체). " +
          "The source is casual/informal — avoid stiff or formal endings.",
      );
    } else if (avgSourceFormality < 0.35) {
      instructions.push(
        "- Use MORE formal Korean (합쇼체 or polite 해요체). " +
          "The source is formal — maintain respectful speech patterns.",
      );
    }
  }

  if (categories.has("energy_shift")) {
    const energyFlags = flags.filter((f) => f.category === "energy_shift");
    const avgSourceEnergy =
      energyFlags.reduce((sum, f) => sum + f.sourceValue, 0) / energyFlags.length;

    if (avgSourceEnergy > 0.6) {
      instructions.push(
        "- Add MORE energy and enthusiasm. Use exclamation marks, emphatic expressions " +
          "(대박, 진짜, 와), and animated speech patterns.",
      );
    } else {
      instructions.push(
        "- Tone DOWN the energy. Use calmer, more measured Korean expressions.",
      );
    }
  }

  if (categories.has("style_stiffening")) {
    instructions.push(
      "- Add natural Korean colloquialisms and filler words (뭔가, 약간, 있잖아, 근데). " +
        "The Korean sounds too stiff — make it more natural and conversational.",
    );
  }

  if (categories.has("humor_loss")) {
    instructions.push(
      "- Preserve the HUMOR from the source. Use Korean humor equivalents, wordplay, " +
        "or expressions like ㅋㅋ, 대박, etc. where appropriate.",
    );
  }

  return instructions.join("\n");
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Split Korean text into sentences using common Korean sentence-ending patterns.
 */
function splitKoreanSentences(text: string): string[] {
  // Split on sentence-ending punctuation, keeping the delimiter
  const sentences = text
    .split(/(?<=[.!?。])\s*/)
    .filter((s) => s.trim().length > 0);

  // If no sentence boundaries found, treat the whole text as one sentence
  return sentences.length > 0 ? sentences : [text];
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}
