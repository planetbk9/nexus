"use client";

import { createContext, useContext, type ReactNode } from "react";
import {
  usePlayerView,
  type PlayerViewState,
} from "@/hooks/use-player-view";

// ---------------------------------------------------------------------------
// Context
// ---------------------------------------------------------------------------

const PlayerViewContext = createContext<PlayerViewState | null>(null);

// ---------------------------------------------------------------------------
// Provider — wraps the app so MiniPlayerBar and FullscreenPlayer share state
// ---------------------------------------------------------------------------

export function PlayerViewProvider({ children }: { children: ReactNode }) {
  const playerView = usePlayerView();

  return (
    <PlayerViewContext.Provider value={playerView}>
      {children}
    </PlayerViewContext.Provider>
  );
}

// ---------------------------------------------------------------------------
// Consumer hook
// ---------------------------------------------------------------------------

export function usePlayerViewContext(): PlayerViewState {
  const ctx = useContext(PlayerViewContext);
  if (!ctx) {
    throw new Error(
      "usePlayerViewContext must be used within a <PlayerViewProvider>"
    );
  }
  return ctx;
}
