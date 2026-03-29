"use client";

import { useState } from "react";
import type { DubbingJob } from "@/types/dubbing";

interface JobErrorDisplayProps {
  job: DubbingJob;
  /** Called when the user clicks retry — receives the original YouTube URL */
  onRetry: (job: DubbingJob) => Promise<void>;
}

/**
 * Formats raw pipeline error messages into user-friendly descriptions.
 */
function friendlyErrorMessage(raw: string | null): string {
  if (!raw) return "An unexpected error occurred during the dubbing process.";

  const lower = raw.toLowerCase();

  if (lower.includes("download") || lower.includes("youtube") || lower.includes("video unavailable"))
    return "Failed to download audio from YouTube. The video may be private, age-restricted, or unavailable.";
  if (lower.includes("transcri") || lower.includes("whisper") || lower.includes("stt"))
    return "Speech-to-text transcription failed. The audio may be too long, corrupted, or unsupported.";
  if (lower.includes("translat") || lower.includes("gpt") || lower.includes("openai"))
    return "Translation to Korean failed. There may be an issue with the translation service.";
  if (lower.includes("elevenlabs") || lower.includes("tts") || lower.includes("synthe") || lower.includes("voice"))
    return "Voice synthesis failed. There may be an issue with the text-to-speech service.";
  if (lower.includes("storage") || lower.includes("upload") || lower.includes("merge"))
    return "Failed to finalize the dubbed audio. There may be a storage or merging issue.";
  if (lower.includes("timeout") || lower.includes("timed out") || lower.includes("150s"))
    return "The dubbing pipeline timed out. Try again — longer videos may need multiple attempts.";
  if (lower.includes("rate limit") || lower.includes("429") || lower.includes("quota"))
    return "API rate limit reached. Please wait a moment and try again.";

  // Truncate overly long technical errors
  if (raw.length > 200) return raw.slice(0, 197) + "...";

  return raw;
}

/**
 * Neobrutalism-styled error display with retry button for failed dubbing jobs.
 * Shows the error message and a prominent retry button that triggers a new dubbing job.
 */
export default function JobErrorDisplay({ job, onRetry }: JobErrorDisplayProps) {
  const [isRetrying, setIsRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);

  if (job.status !== "failed") return null;

  const handleRetry = async (e: React.MouseEvent | React.KeyboardEvent) => {
    e.stopPropagation();
    if (isRetrying) return;
    setIsRetrying(true);
    setRetryError(null);
    try {
      await onRetry(job);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Retry failed — please try again.";
      setRetryError(msg);
    } finally {
      setIsRetrying(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      handleRetry(e);
    }
  };

  return (
    <div
      className="
        mt-3 border-3 border-[var(--neo-red)] rounded-lg
        bg-red-50 overflow-hidden
      "
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      {/* Error header bar */}
      <div className="flex items-center gap-2 px-3 py-2 bg-[var(--neo-red)] border-b-3 border-[var(--neo-red)]">
        {/* Warning icon */}
        <svg
          className="w-4 h-4 text-white flex-shrink-0"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2.5}
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z"
          />
        </svg>
        <span className="text-xs font-black uppercase tracking-wider text-white">
          Dubbing Failed
        </span>
      </div>

      {/* Error message body */}
      <div className="px-3 py-3">
        <p className="text-sm font-bold text-[var(--neo-red)] leading-snug mb-3">
          {friendlyErrorMessage(job.error_message)}
        </p>

        {/* Technical error details (collapsible) */}
        {job.error_message && job.error_message.length > 50 && (
          <details className="mb-3 group">
            <summary className="text-[11px] font-bold text-gray-500 cursor-pointer hover:text-gray-700 select-none">
              Show technical details
            </summary>
            <pre className="mt-1 text-[11px] font-mono text-gray-500 bg-gray-100 border border-gray-300 rounded px-2 py-1.5 overflow-x-auto whitespace-pre-wrap break-words max-h-24 overflow-y-auto">
              {job.error_message}
            </pre>
          </details>
        )}

        {/* Retry error feedback */}
        {retryError && (
          <p
            role="alert"
            className="text-xs font-bold text-[var(--neo-red)] bg-red-100 border-2 border-[var(--neo-red)] rounded-md px-2 py-1.5 mb-3"
          >
            {retryError}
          </p>
        )}

        {/* Retry button */}
        <button
          type="button"
          disabled={isRetrying}
          onClick={handleRetry}
          onKeyDown={handleKeyDown}
          className={`
            inline-flex items-center gap-2
            text-xs font-black uppercase tracking-wider
            border-3 border-black rounded-lg px-4 py-2
            shadow-[3px_3px_0px_0px_rgba(0,0,0,1)]
            transition-all duration-100
            focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--neo-orange)] focus-visible:ring-offset-2
            ${
              isRetrying
                ? "bg-gray-200 text-gray-500 cursor-not-allowed shadow-[1px_1px_0px_0px_rgba(0,0,0,1)]"
                : `bg-[var(--neo-orange)] text-black cursor-pointer
                   hover:shadow-[5px_5px_0px_0px_rgba(0,0,0,1)]
                   hover:translate-x-[-2px] hover:translate-y-[-2px]
                   active:shadow-[0px_0px_0px_0px_rgba(0,0,0,1)]
                   active:translate-x-[3px] active:translate-y-[3px]`
            }
          `}
          aria-label={`Retry dubbing for ${job.title || "this video"}`}
        >
          {isRetrying ? (
            <>
              {/* Spinner */}
              <svg
                className="w-3.5 h-3.5 animate-spin"
                fill="none"
                viewBox="0 0 24 24"
              >
                <circle
                  className="opacity-25"
                  cx="12"
                  cy="12"
                  r="10"
                  stroke="currentColor"
                  strokeWidth="4"
                />
                <path
                  className="opacity-75"
                  fill="currentColor"
                  d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
                />
              </svg>
              Retrying...
            </>
          ) : (
            <>
              {/* Retry icon */}
              <svg
                className="w-3.5 h-3.5"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2.5}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0l3.181 3.183a8.25 8.25 0 0013.803-3.7M4.031 9.865a8.25 8.25 0 0113.803-3.7l3.181 3.182"
                />
              </svg>
              Retry Dubbing
            </>
          )}
        </button>
      </div>
    </div>
  );
}
