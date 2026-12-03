"use client";

import { useEffect, useState } from "react";
import { isMuted, setMuted, primeAudio, sfx } from "@/lib/sound";

export function MuteToggle() {
  const [muted, setMutedState] = useState(false);

  useEffect(() => {
    primeAudio();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read stored pref after hydration
    setMutedState(isMuted());
  }, []);

  function toggle() {
    const next = !muted;
    setMuted(next);
    setMutedState(next);
    // Play a confirmation blip when turning sound ON (also unlocks iOS audio).
    if (!next) sfx.blip();
  }

  return (
    <button
      onClick={toggle}
      aria-label={muted ? "Unmute sounds" : "Mute sounds"}
      className="fixed top-[calc(env(safe-area-inset-top)+0.75rem)] right-4 z-40 h-10 w-10 rounded-full bg-pub-ink/10 hover:bg-pub-ink/20 text-pub-ink flex items-center justify-center transition"
    >
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor" stroke="none" />
        {muted ? (
          <path d="M16 9.5l5 5M21 9.5l-5 5" />
        ) : (
          <>
            <path d="M15.5 9a4 4 0 0 1 0 6" />
            <path d="M18 6.5a7.5 7.5 0 0 1 0 11" />
          </>
        )}
      </svg>
    </button>
  );
}
