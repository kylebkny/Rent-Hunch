"use client";

import { useEffect, useState } from "react";

export function HowToPlay() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    try {
      if (!localStorage.getItem("wtr-seen-help")) {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- first-visit open
        setOpen(true);
        localStorage.setItem("wtr-seen-help", "1");
      }
    } catch {
      // localStorage unavailable — help just won't auto-open.
    }
  }, []);

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        aria-label="How to play"
        className="fixed top-[calc(env(safe-area-inset-top)+0.75rem)] left-4 z-40 h-10 w-10 rounded-full bg-pub-ink/10 hover:bg-pub-ink/20 text-pub-ink font-semibold flex items-center justify-center transition"
      >
        ?
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-pub-ink/70 p-4"
          onClick={() => setOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-3xl bg-pub-ink text-pub-bg p-6 flex flex-col gap-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-h3">How to play</h2>
              <button onClick={() => setOpen(false)} aria-label="Close" className="text-panel-2 text-xl leading-none">✕</button>
            </div>
            <ol className="flex flex-col gap-3 text-sm text-pub-bg">
              <Rule n="1">Study today&apos;s NYC listing — a new clue unlocks with each guess.</Rule>
              <Rule n="2">Make up to <b>4 guesses</b> at the monthly rent. After each, you&apos;ll see if you&apos;re <b>too high or low</b> and how <b>warm</b> you are (🟩 hot · 🟨 warm · 🟥 cold).</Rule>
              <Rule n="3">Your score is set by your <b>closest</b> guess. Nailing it early earns a small bonus, but getting close is what matters.</Rule>
              <Rule n="4">Come back every day to build your <b>streak</b> and climb the leaderboard.</Rule>
            </ol>
            <div className="rounded-xl bg-panel-soft p-3 text-xs text-panel-2">
              <b className="text-pub-bg">New to NYC rents?</b> As a rough anchor, studios run
              ~$2,500–3,800, 1-beds ~$3,000–5,000, and 2-beds ~$3,800–7,000 — Manhattan,
              trendier, waterfront, and doorman buildings push higher; outer Brooklyn is lower.
              The neighborhood note under each clue tells you how pricey the area tends to be.
            </div>
            <button
              onClick={() => setOpen(false)}
              className="rounded-full bg-pub-bg text-pub-ink font-semibold py-3 hover:bg-pub-bg-soft transition"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
}

function Rule({ n, children }: { n: string; children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="shrink-0 h-6 w-6 rounded-full bg-pub-bg text-pub-ink text-xs font-semibold flex items-center justify-center">{n}</span>
      <span>{children}</span>
    </li>
  );
}
