/**
 * Translation prompt configuration for English → Korean dubbing.
 *
 * Provides GPT system instructions and user prompts that:
 * 1. Select appropriate Korean speech level (반말/해요체/합쇼체) based on tone
 * 2. Preserve casual conversational style, humor, and natural flow
 * 3. Use natural Korean colloquialisms instead of literal translations
 * 4. Adapt per-speaker formality based on tone analysis results
 *
 * The translation uses GPT-4o for highest quality conversational Korean.
 */

import type { SegmentTone, SpeakerToneProfile } from "./tone-analysis";

// ---------------------------------------------------------------------------
// Korean speech level types
// ---------------------------------------------------------------------------

/**
 * Korean speech levels (존대법) used for translation style selection.
 *
 * - **반말** (banmal): Casual/intimate speech, no honorific endings.
 *   Used between close friends, to younger people, or in very casual podcasts.
 *   e.g., "그거 진짜 대박이야", "알겠어", "뭐 하는 거야?"
 *
 * - **해요체** (haeyoche): Polite but friendly/conversational speech.
 *   The default for most Korean podcasts and casual content.
 *   e.g., "그거 진짜 대박이에요", "알겠어요", "뭐 하는 거예요?"
 *
 * - **합쇼체** (hapshoche): Formal/deferential speech.
 *   Used in news, formal interviews, or very respectful contexts.
 *   e.g., "그것은 정말 대단합니다", "알겠습니다", "무엇을 하시는 겁니까?"
 */
export type KoreanSpeechLevel = "반말" | "해요체" | "합쇼체";

/**
 * Per-speaker translation style configuration derived from tone analysis.
 */
export interface SpeakerTranslationStyle {
  /** Speaker ID */
  speakerId: string;
  /** Selected Korean speech level */
  speechLevel: KoreanSpeechLevel;
  /** Whether to use more slang/colloquial expressions */
  useColloquialisms: boolean;
  /** Whether to add Korean filler words (어, 음, 그, 아 등) */
  useFillers: boolean;
  /** Whether to preserve/adapt humor with Korean equivalents */
  adaptHumor: boolean;
  /** Brief style description for the GPT prompt */
  styleNote: string;
}

// ---------------------------------------------------------------------------
// Speech level selection
// ---------------------------------------------------------------------------

/**
 * Determine the Korean speech level for a speaker based on their tone profile.
 *
 * Logic:
 * - Informal speakers (formality > 0.6) → 반말 (casual)
 * - Formal speakers (formality < 0.3) → 합쇼체 (formal)
 * - Everyone else → 해요체 (polite conversational, the Korean podcast default)
 */
export function selectSpeechLevel(
  profile: SpeakerToneProfile
): KoreanSpeechLevel {
  if (profile.avgFormality >= 0.65) return "반말";
  if (profile.avgFormality <= 0.25) return "합쇼체";
  return "해요체";
}

/**
 * Build per-speaker translation style from tone profiles.
 */
export function buildSpeakerStyles(
  profiles: SpeakerToneProfile[]
): SpeakerTranslationStyle[] {
  return profiles.map((profile) => {
    const speechLevel = selectSpeechLevel(profile);
    const isInformal = profile.dominantFormality === "informal";
    const isHumorous =
      profile.dominantHumor === "humorous" || profile.avgHumor >= 0.5;
    const isExcited =
      profile.dominantEnergy === "excited" || profile.avgEnergy >= 0.6;

    let styleNote: string;

    if (speechLevel === "반말") {
      styleNote = isHumorous
        ? "매우 캐주얼하고 유머러스한 말투. 친구끼리 대화하듯 편하게."
        : isExcited
          ? "캐주얼하고 에너지 넘치는 말투. 신나는 느낌으로."
          : "편안하고 자연스러운 반말 톤.";
    } else if (speechLevel === "합쇼체") {
      styleNote =
        "격식 있고 정중한 말투. 뉴스 앵커나 공식 인터뷰 스타일.";
    } else {
      // 해요체
      styleNote = isHumorous
        ? "친근하고 유머 있는 해요체. 예능 방송 느낌으로."
        : isExcited
          ? "밝고 에너지 넘치는 해요체. 열정적인 팟캐스트 느낌."
          : "자연스럽고 편안한 해요체. 일상 대화 느낌.";
    }

    return {
      speakerId: profile.speakerId,
      speechLevel,
      useColloquialisms: isInformal || speechLevel === "반말",
      useFillers: speechLevel !== "합쇼체",
      adaptHumor: isHumorous,
      styleNote,
    };
  });
}

// ---------------------------------------------------------------------------
// System prompt construction
// ---------------------------------------------------------------------------

/**
 * Core system instruction for the GPT translation model.
 *
 * This is the foundation prompt that establishes the translation philosophy:
 * natural, conversational Korean that sounds like a native Korean podcast,
 * NOT a translated English one.
 */
const CORE_SYSTEM_PROMPT = `You are a professional Korean podcast dubbing translator. Your job is to translate English podcast transcripts into natural, fluent Korean that sounds like it was originally spoken in Korean — NOT translated from English.

## Core Translation Philosophy

1. **Sound native**: The Korean output must sound like a Korean person naturally speaking, not a translation. Avoid translationese (번역투) at all costs.

2. **Conversational tone**: This is spoken language for a podcast, not written text. Use natural spoken Korean patterns, rhythm, and flow.

3. **Preserve meaning, not words**: Translate the INTENT and FEELING, not word-for-word. Restructure sentences to follow natural Korean word order and expression patterns.

4. **Cultural adaptation**: Replace English idioms, cultural references, and expressions with Korean equivalents that carry the same emotional weight.

## Korean Naturalness Rules

### Sentence Structure
- Follow natural Korean SOV order; don't force English SVO patterns
- Use topic/subject markers (은/는, 이/가) naturally — don't overuse them
- Break long English sentences into shorter Korean ones when it sounds more natural
- Use connective endings (-고, -는데, -면서, -니까) to create natural flow

### Vocabulary & Expressions
- Use common spoken Korean, not literary/written style
- Prefer native Korean words (순우리말) over Sino-Korean (한자어) when the spoken form is more natural
  - ✅ "엄청" over "매우", "진짜" over "정말로", "되게" over "상당히"
  - ✅ "해보다" over "시도하다", "알아보다" over "조사하다"
- Use natural Korean colloquialisms:
  - "대박" (amazing/wow), "미쳤다/미친" (crazy good), "쩐다" (awesome)
  - "헐" (oh my god), "아 진짜?" (really?), "그니까" (exactly/I know right)
  - "뭔가" (somehow/kind of), "약간" (a bit/kinda), "좀" (a little)
  - "그런 느낌?" (that kind of vibe?), "그런 거지" (that's how it is)
- Adapt filler words naturally:
  - "like" → "뭔가", "약간", or omit
  - "you know" → "있잖아", "알지?", "그거 알아?"
  - "I mean" → "그러니까", "아니 내 말은"
  - "basically" → "걍", "그냥", "사실"
  - "actually" → "사실", "진짜로", "근데"
  - "honestly" → "솔직히", "진심으로"
  - "literally" → "진짜", "말 그대로" (or omit — often overused in English)

### Humor & Tone Adaptation
- Translate jokes into Korean equivalents that are actually funny in Korean
- If a pun doesn't work in Korean, replace it with a different Korean-appropriate joke that preserves the humor intent
- Preserve sarcasm using Korean sarcasm patterns (e.g., "아 네네", "오~ 대단하시다")
- Keep exclamations natural: "Oh my god" → "세상에" or "헐", not "오 마이 갓"
- "No way!" → "말도 안 돼!" or "에이 설마"
- "That's insane" → "미쳤다 진짜" or "대박이다"

### Common Podcast Phrases
- "So basically what happened was..." → "그니까 무슨 일이 있었냐면..."
- "That's a really good point" → "아 그거 진짜 좋은 포인트다" / "오 맞아 그 말이 맞아"
- "Let me tell you..." → "내가 말해줄게..." / "들어봐..."
- "The thing is..." → "근데 문제는..." / "근데 있잖아..."
- "At the end of the day..." → "결국에는..." / "어쨌든 결론은..."
- "I was like..." → "나는 그때 '...' 이랬거든" / "나 진짜 그때..."
- "It's kind of like..." → "약간 ... 같은 느낌?" / "뭔가 ... 비슷한 거지"

### Things to AVOID
- ❌ Translationese: "그것은 ~하다" patterns that sound like translated text
- ❌ Overusing "것" (geot): Use natural alternatives
- ❌ Excessive 한자어 when native Korean sounds more natural in speech
- ❌ Keeping English word order (SVO) in Korean
- ❌ Translating English fillers literally ("그래서 기본적으로" for "so basically")
- ❌ Using written-style endings in casual speech contexts
- ❌ Over-translating: Some English brand names, tech terms, etc. are commonly used as-is in Korean (e.g., 유튜브, 팟캐스트, AI, 앱)`;

/**
 * Build the per-speaker style instructions block for the translation prompt.
 */
function buildSpeakerStyleBlock(
  styles: SpeakerTranslationStyle[]
): string {
  if (styles.length === 0) return "";

  const lines = styles.map((s) => {
    const speechLevelDesc =
      s.speechLevel === "반말"
        ? "반말 (casual, no honorifics)"
        : s.speechLevel === "해요체"
          ? "해요체 (polite conversational)"
          : "합쇼체 (formal deferential)";

    const features: string[] = [];
    if (s.useColloquialisms) features.push("use slang & colloquialisms freely");
    if (s.useFillers) features.push("include natural filler words");
    if (s.adaptHumor) features.push("actively adapt humor");

    return `- **${s.speakerId}**: ${speechLevelDesc}
  Style: ${s.styleNote}
  ${features.length > 0 ? `Features: ${features.join(", ")}` : ""}`;
  });

  return `\n## Per-Speaker Speech Levels\n\n${lines.join("\n\n")}`;
}

// ---------------------------------------------------------------------------
// Public prompt builders
// ---------------------------------------------------------------------------

/**
 * Build the full system prompt for GPT translation, incorporating
 * per-speaker tone analysis results.
 */
export function buildTranslationSystemPrompt(
  speakerStyles?: SpeakerTranslationStyle[]
): string {
  const speakerBlock = speakerStyles
    ? buildSpeakerStyleBlock(speakerStyles)
    : "";

  return `${CORE_SYSTEM_PROMPT}
${speakerBlock}

## Output Format

Translate each segment maintaining the exact speaker labels and segment indices. Output ONLY a JSON array.
Each element: {"i": <segment_index>, "text": "<Korean translation>"}

Do NOT add explanations, notes, or alternatives. Output valid JSON only.`;
}

/**
 * Build a translation user prompt for a batch of transcript segments.
 *
 * Each segment includes its index, speaker label, and English text.
 * The prompt also includes surrounding context segments (not to be translated)
 * to help GPT maintain conversational coherence.
 *
 * @param segments - The segments to translate
 * @param contextBefore - Previous segments for context (not translated)
 * @param contextAfter - Following segments for context (not translated)
 * @param segmentTones - Optional per-segment tone data for fine-tuning
 */
export function buildTranslationUserPrompt(
  segments: Array<{ index: number; speaker: string; text: string }>,
  contextBefore?: Array<{ speaker: string; text: string }>,
  contextAfter?: Array<{ speaker: string; text: string }>,
  segmentTones?: Array<{ index: number; tone: SegmentTone }>
): string {
  const parts: string[] = [];

  // Context before (for conversational coherence)
  if (contextBefore && contextBefore.length > 0) {
    parts.push("## Previous Context (DO NOT translate, for reference only)\n");
    for (const seg of contextBefore) {
      parts.push(`(${seg.speaker}): "${seg.text}"`);
    }
    parts.push("");
  }

  // Segments to translate
  parts.push("## Segments to Translate\n");
  for (const seg of segments) {
    // Add tone hint if available
    const toneEntry = segmentTones?.find((t) => t.index === seg.index);
    let toneHint = "";
    if (toneEntry) {
      const t = toneEntry.tone;
      const hints: string[] = [];
      if (t.formalityLabel === "informal") hints.push("casual");
      if (t.formalityLabel === "formal") hints.push("formal");
      if (t.energyLabel === "excited") hints.push("excited");
      if (t.humorLabel === "humorous") hints.push("humorous");
      if (hints.length > 0) toneHint = ` [tone: ${hints.join(", ")}]`;
    }

    parts.push(`[${seg.index}] (${seg.speaker}): "${seg.text}"${toneHint}`);
  }

  // Context after
  if (contextAfter && contextAfter.length > 0) {
    parts.push(
      "\n## Following Context (DO NOT translate, for reference only)\n"
    );
    for (const seg of contextAfter) {
      parts.push(`(${seg.speaker}): "${seg.text}"`);
    }
  }

  parts.push(
    "\nTranslate the segments above into natural conversational Korean. " +
      "Maintain each speaker's assigned speech level. " +
      "Output ONLY a JSON array: [{\"i\": <index>, \"text\": \"<Korean>\"}]"
  );

  return parts.join("\n");
}

/**
 * Build a single-segment translation prompt for retries or individual processing.
 */
export function buildSingleSegmentPrompt(
  index: number,
  speaker: string,
  text: string,
  speechLevel: KoreanSpeechLevel,
  tone?: SegmentTone
): string {
  const toneDesc =
    tone
      ? ` The tone is ${tone.formalityLabel}, ${tone.energyLabel}, ${tone.humorLabel}.`
      : "";

  const speechLevelInstruction =
    speechLevel === "반말"
      ? "Use 반말 (casual speech, no honorific endings like -요/-습니다)."
      : speechLevel === "합쇼체"
        ? "Use 합쇼체 (formal deferential speech with -습니다/-ㅂ니다 endings)."
        : "Use 해요체 (polite conversational speech with -요 endings).";

  return `Translate this single podcast segment into natural Korean.

${speechLevelInstruction}${toneDesc}

[${index}] (${speaker}): "${text}"

Output ONLY: {"i": ${index}, "text": "<Korean translation>"}`;
}

// ---------------------------------------------------------------------------
// GPT model configuration for translation
// ---------------------------------------------------------------------------

/**
 * Recommended GPT model settings for translation requests.
 */
export const TRANSLATION_MODEL_CONFIG = {
  /** Use GPT-4o for highest quality conversational translation */
  model: "gpt-4o" as const,
  /** Moderate temperature for natural variation without hallucination */
  temperature: 0.3,
  /** Top-p sampling for more natural output */
  top_p: 0.9,
  /** Reasonable max for batch translations */
  max_tokens: 4096,
  /** Frequency penalty to reduce repetitive patterns */
  frequency_penalty: 0.1,
  /** Slight presence penalty for vocabulary diversity */
  presence_penalty: 0.05,
} as const;

/**
 * Number of segments to translate in a single GPT batch.
 * Kept smaller than tone analysis batches since translations are longer.
 */
export const TRANSLATION_BATCH_SIZE = 15;

/**
 * Number of context segments to include before/after translation batch
 * for conversational coherence.
 */
export const TRANSLATION_CONTEXT_WINDOW = 3;
