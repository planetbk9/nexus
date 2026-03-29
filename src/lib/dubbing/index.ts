/**
 * Dubbing pipeline modules.
 */
export { triggerDubbingPipeline, updateJob, markJobFailed } from "./trigger";
export {
  diarizeSpeakers,
  extractSpeakers,
  classifyGenders,
  assignVoices,
  type SpeakerProfile,
  type DiarizationResult,
} from "./diarization";
export {
  VOICE_POOL,
  getVoicesByGender,
  getPoolSize,
  pickVoice,
  findVoiceById,
  VoiceAssignmentManager,
  type VoiceEntry,
  type VoiceAssignment,
  type VoiceAssignmentSnapshot,
} from "./voice-pool";
export {
  analyzeTranscriptTone,
  analyzeSegmentToneHeuristic,
  type SegmentTone,
  type SpeakerToneProfile,
  type ToneAnalysisResult,
} from "./tone-analysis";
export {
  selectSpeechLevel,
  buildSpeakerStyles,
  buildTranslationSystemPrompt,
  buildTranslationUserPrompt,
  buildSingleSegmentPrompt,
  TRANSLATION_MODEL_CONFIG,
  TRANSLATION_BATCH_SIZE,
  TRANSLATION_CONTEXT_WINDOW,
  type KoreanSpeechLevel,
  type SpeakerTranslationStyle,
} from "./translation-prompts";
export {
  synthesizeAllSegments,
  toneToVoiceSettings,
  type SynthesizedSegment,
  type SynthesisResult,
  type VoiceSettings,
  type SynthesisProgressCallback,
  type TTSRequestConfig,
} from "./tts";
export {
  runAudioProcessingPipeline,
  runDiarizationStage,
  runToneAnalysisStage,
  runSynthesisStage,
  synthesizeChunk,
  collectOrderedAudio,
  type PipelineStage,
  type PipelineProgressCallback,
  type DiarizationStageResult,
  type AudioProcessingResult,
} from "./pipeline";
export {
  validateTranslationTone,
  getSegmentsNeedingRetranslation,
  buildToneCorrectionInstruction,
  analyzeKoreanToneMarkers,
  type ToneDriftFlag,
  type ToneDriftSeverity,
  type ToneDriftCategory,
  type KoreanToneMarkers,
  type TranslationValidationResult,
  type SegmentValidationResult,
} from "./translation-validator";
