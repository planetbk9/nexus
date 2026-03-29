"use client";

import { useState, useCallback, type FormEvent } from "react";
import { isValidYouTubeUrl } from "@/lib/validators";

interface UrlInputFormProps {
  onSubmit: (url: string) => Promise<void> | void;
  isSubmitting?: boolean;
  /** External error surfaced from the API layer */
  apiError?: string | null;
  /** Brief success message after a job is created */
  successMessage?: string | null;
}

export default function UrlInputForm({
  onSubmit,
  isSubmitting = false,
  apiError = null,
  successMessage = null,
}: UrlInputFormProps) {
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);

  const validate = useCallback((value: string): string | null => {
    if (!value.trim()) return "Please enter a YouTube URL";
    if (!isValidYouTubeUrl(value)) return "Please enter a valid YouTube URL";
    return null;
  }, []);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const validationError = validate(url);
    setTouched(true);
    if (validationError) {
      setError(validationError);
      return;
    }
    setError(null);
    try {
      await onSubmit(url.trim());
      // Only clear the form on successful submission
      setUrl("");
      setTouched(false);
    } catch {
      // Error is handled by the parent via apiError prop;
      // keep the URL in the input so the user can retry.
    }
  };

  const handleChange = (value: string) => {
    setUrl(value);
    if (touched) {
      setError(validate(value));
    }
  };

  const handleBlur = () => {
    setTouched(true);
    if (url) {
      setError(validate(url));
    }
  };

  return (
    <form onSubmit={handleSubmit} className="w-full max-w-2xl mx-auto">
      <div className="flex flex-col gap-3">
        <label
          htmlFor="youtube-url"
          className="text-lg font-black uppercase tracking-wide text-black"
        >
          Paste YouTube URL
        </label>

        <div className="flex flex-col sm:flex-row gap-3">
          {/* Neobrutalism Input Field */}
          <div className="flex-1 relative">
            <input
              id="youtube-url"
              type="url"
              value={url}
              onChange={(e) => handleChange(e.target.value)}
              onBlur={handleBlur}
              placeholder="https://youtube.com/watch?v=..."
              disabled={isSubmitting}
              className={`
                w-full px-4 py-3 text-base font-bold
                bg-white text-black placeholder-gray-400
                border-3 border-black rounded-lg
                shadow-[4px_4px_0px_0px_rgba(0,0,0,1)]
                outline-none transition-all duration-150
                focus:shadow-[6px_6px_0px_0px_rgba(0,0,0,1)]
                focus:translate-x-[-2px] focus:translate-y-[-2px]
                disabled:opacity-50 disabled:cursor-not-allowed
                ${error && touched ? "border-red-500 bg-red-50 shadow-[4px_4px_0px_0px_rgba(239,68,68,1)]" : ""}
              `}
              aria-invalid={!!error && touched}
              aria-describedby={error && touched ? "url-error" : undefined}
            />
          </div>

          {/* Neobrutalism Submit Button */}
          <button
            type="submit"
            disabled={isSubmitting}
            className={`
              px-6 py-3 text-base font-black uppercase tracking-wider
              text-black bg-[#FFE156]
              border-3 border-black rounded-lg
              shadow-[4px_4px_0px_0px_rgba(0,0,0,1)]
              transition-all duration-150
              hover:shadow-[6px_6px_0px_0px_rgba(0,0,0,1)]
              hover:translate-x-[-2px] hover:translate-y-[-2px]
              active:shadow-[0px_0px_0px_0px_rgba(0,0,0,1)]
              active:translate-x-[4px] active:translate-y-[4px]
              disabled:opacity-50 disabled:cursor-not-allowed
              disabled:hover:shadow-[4px_4px_0px_0px_rgba(0,0,0,1)]
              disabled:hover:translate-x-0 disabled:hover:translate-y-0
              whitespace-nowrap cursor-pointer
            `}
          >
            {isSubmitting ? (
              <span className="flex items-center gap-2">
                <svg
                  className="animate-spin h-4 w-4"
                  viewBox="0 0 24 24"
                  fill="none"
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
                Submitting...
              </span>
            ) : (
              "Dub It!"
            )}
          </button>
        </div>

        {/* Validation Error */}
        {error && touched && (
          <p
            id="url-error"
            role="alert"
            className="text-sm font-bold text-red-600 bg-red-100 border-2 border-red-500 rounded-md px-3 py-2"
          >
            {error}
          </p>
        )}

        {/* API Error */}
        {apiError && !error && (
          <p
            role="alert"
            className="text-sm font-bold text-red-600 bg-red-100 border-2 border-red-500 rounded-md px-3 py-2 flex items-center gap-2"
          >
            <span className="text-base">✕</span>
            {apiError}
          </p>
        )}

        {/* Success Message */}
        {successMessage && !isSubmitting && !error && !apiError && (
          <p
            role="status"
            className="text-sm font-bold text-green-800 bg-[var(--neo-green)] border-2 border-black rounded-md px-3 py-2 flex items-center gap-2 shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]"
          >
            <span className="text-base">✓</span>
            {successMessage}
          </p>
        )}
      </div>
    </form>
  );
}
