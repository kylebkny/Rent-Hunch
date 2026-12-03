"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { MAX_POSSIBLE_SCORE, isWin } from "@/lib/scoring";
import { WarmthMeter } from "@/components/WarmthMeter";
import { PHOTO_REMOVED_NOTE } from "@/lib/credit";
import { shareResult } from "@/lib/share";
import { WILDCARD_LABEL } from "@/lib/category";
import { SITE_NAME } from "@/lib/brand";
import { sfx } from "@/lib/sound";
import { buzz } from "@/lib/haptics";
import { useCountUp } from "@/lib/useCountUp";
import { Confetti } from "@/components/Confetti";
import { ReminderToggle } from "@/components/ReminderToggle";
import type { GuessFinalResponse, TodayChallengeResponse } from "@/lib/types";

function nextEtMidnightCountdown(): string {
  const now = new Date();
  // Current ET wall-clock time.
  const et = new Date(now.toLocaleString("en-US", { timeZone: "America/New_York" }));
  const next = new Date(et);
  next.setHours(24, 0, 0, 0);
  const ms = next.getTime() - et.getTime();
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(h)}:${pad(m)}:${pad(s)}`;
}

export function RevealScreen({
  today,
  reveal,
}: {
  today: TodayChallengeResponse;
  reveal: GuessFinalResponse;
}) {
  const { edition, score, actual_rent, crowd_avg, best_guess, guesses, percentile, streak, listing_url, rank, players_today, rent_label, credit } = reveal;

  const [shareStatus, setShareStatus] = useState<string | null>(null);
  const [countdown, setCountdown] = useState(nextEtMidnightCountdown);
  const played = useRef(false);
  const won = isWin(best_guess, actual_rent);
  const celebrate = won;

  const displayScore = useCountUp(score, 1000);
  const displayRent = useCountUp(actual_rent, 1100);
  const bands = guesses.map((g) => g.band);

  useEffect(() => {
    if (played.current) return;
    played.current = true;
    if (celebrate) { sfx.win(score); buzz.win(); }
    else { sfx.low(); buzz.low(); }
  }, [score, celebrate]);

  useEffect(() => {
    const t = setInterval(() => setCountdown(nextEtMidnightCountdown()), 1000);
    return () => clearInterval(t);
  }, []);

  async function handleShare() {
    setShareStatus(null);
    const result = await shareResult({
      edition,
      score,
      bands,
      guessesUsed: reveal.guesses_used,
      neighborhood: today.clues.neighborhood,
      beds: today.clues.beds,
      wildcard: today.wildcard,
    });
    if (result === "copied") setShareStatus("Result copied. Paste it anywhere.");
    if (result === "downloaded") setShareStatus("Saved image — share it from your photos.");
    if (result === "failed") setShareStatus("Couldn't share — try again.");
  }

  const offBy = Math.abs(best_guess - actual_rent);
  const offPct = Math.round((offBy / actual_rent) * 100);

  return (
    <div className="w-full max-w-md mx-auto flex flex-col gap-5 rounded-3xl bg-pub-ink text-pub-bg p-6 shadow-2xl shadow-pub-ink/15">
      {celebrate && <Confetti />}
      <p className="eyebrow text-center">
        {SITE_NAME} #{edition}
        {today.wildcard ? ` · ${WILDCARD_LABEL}` : ""}
      </p>

      {today.photos_removed && (
        <p className="text-center text-xs text-panel-2">{PHOTO_REMOVED_NOTE}</p>
      )}
      {today.photos.length > 0 && (
        <div className="flex gap-2 overflow-x-auto -mx-1 px-1 pb-1">
          {today.photos.map((photo, i) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={i}
              src={photo}
              alt={`Listing photo ${i + 1}`}
              className={`${today.photos.length === 1 ? "w-full" : "w-52 shrink-0"} aspect-[16/10] object-cover rounded-2xl`}
            />
          ))}
        </div>
      )}

      <div className="flex items-center justify-center overflow-hidden rounded-2xl bg-panel-soft py-8">
        <div className="animate-stamp-pop inline-block border-[3px] border-pub-bg bg-pub-ink px-7 py-3">
          <div className="eyebrow text-center mb-0.5">{rent_label}</div>
          <div className="text-4xl font-bold tracking-tight text-center tabular-nums whitespace-nowrap">
            ${displayRent.toLocaleString()}
          </div>
        </div>
      </div>

      <div className="flex flex-col items-center gap-2">
        <p className="font-display text-h3 text-pub-bg">
          {won
            ? offBy === 0
              ? "Dead on."
              : `Nailed it. Within ${Math.max(offPct, 1)}%`
            : offPct <= 20
              ? `So close — ${offPct}% off`
              : `${offPct}% off`}
        </p>
        <div className="inline-flex items-baseline gap-2 rounded-full border border-panel-rule px-4 py-1.5">
          <span className="text-2xl font-bold tabular-nums">{displayScore}</span>
          <span className="text-sm font-medium">/ {MAX_POSSIBLE_SCORE} pts</span>
        </div>
        <div className="flex items-end gap-3" aria-label="Your guesses, warmest heaviest">
          {bands.map((b, i) => (
            <WarmthMeter key={i} band={b} className="h-6 [&>span]:w-[5px]" />
          ))}
        </div>
        <p className="text-sm text-panel-2">
          Best guess{" "}
          <span className="font-semibold text-pub-bg tabular-nums">${best_guess.toLocaleString()}</span>{" "}
          · <span className="tabular-nums">${offBy.toLocaleString()}</span> off · crowd guessed{" "}
          <span className="tabular-nums">${crowd_avg.toLocaleString()}</span>
        </p>
      </div>

      <div className="flex flex-col gap-1.5">
        {guesses.map((g, i) => (
          <div key={i} className="flex items-center justify-between text-sm text-panel-2">
            <span className="tabular-nums">Guess {i + 1}: ${g.amount.toLocaleString()}</span>
            <WarmthMeter band={g.band} />
          </div>
        ))}
      </div>

      <dl className="grid grid-cols-3 gap-2 text-center border-y border-panel-rule py-4">
        <Stat label="Rank today" value={`#${rank}`} />
        <Stat label="Streak" value={`${streak} ${streak === 1 ? "day" : "days"}`} />
        <Stat label="Beat" value={`${percentile}%`} />
      </dl>

      <Link
        href="/leaderboard"
        className="w-full rounded-full bg-pub-bg text-pub-ink font-semibold py-3 text-center hover:bg-pub-bg-soft transition"
      >
        You&apos;re #{rank} of {players_today} today · see the leaderboard
      </Link>

      {listing_url && (
        <a
          href={listing_url}
          target="_blank"
          rel="noopener noreferrer"
          className="tap-link text-center text-sm font-medium text-pub-bg"
        >
          See the original listing ↗
        </a>
      )}
      {credit && <p className="text-center text-xs text-panel-2">{credit}</p>}

      <button
        onClick={handleShare}
        className="w-full rounded-full border border-panel-rule text-pub-bg font-semibold py-3 px-6 hover:border-pub-bg transition"
      >
        Share result
      </button>
      {shareStatus && <p className="text-xs text-panel-2 text-center">{shareStatus}</p>}

      <NameEditor initial={reveal.display_name} />

      <p className="text-center text-sm text-panel-2">
        Next listing in <span className="font-semibold text-pub-bg tabular-nums">{countdown}</span>
      </p>

      <ReminderToggle />

      <Link
        href="/play"
        className="w-full rounded-full border border-panel-rule text-pub-bg font-semibold py-3 text-center hover:border-pub-bg transition"
      >
        Keep playing — free play →
      </Link>

      <div className="flex justify-center text-sm font-medium text-panel-2">
        <Link href="/history" className="hover:text-pub-bg transition">History</Link>
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="eyebrow">{label}</dt>
      <dd className="text-lg font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

/** Lets the (anonymous) player set the name shown on the leaderboard — no
 *  login required. */
function NameEditor({ initial }: { initial: string | null }) {
  const [name, setName] = useState(initial ?? "");
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(initial ?? "");
  const [saving, setSaving] = useState(false);

  async function save() {
    const trimmed = draft.trim();
    if (!trimmed) return;
    setSaving(true);
    const res = await fetch("/api/profile", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ display_name: trimmed }),
    });
    setSaving(false);
    if (res.ok) {
      const data = await res.json();
      setName(data.display_name);
      setEditing(false);
    }
  }

  if (editing) {
    return (
      <div className="flex gap-2">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          maxLength={20}
          placeholder="Your name"
          autoFocus
          className="flex-1 rounded-full border border-panel-rule px-4 py-2 text-sm focus:outline-none focus:border-pub-bg"
        />
        <button
          onClick={save}
          disabled={saving}
          className="rounded-full bg-pub-bg text-pub-ink px-4 text-sm font-medium disabled:opacity-50"
        >
          {saving ? "…" : "Save"}
        </button>
      </div>
    );
  }

  return (
    <p className="text-center text-xs text-panel-2">
      {name ? <>Playing as <span className="font-medium text-pub-bg">{name}</span> · </> : "Leaderboard shows Anonymous · "}
      <button onClick={() => setEditing(true)} className="underline hover:text-pub-bg">
        {name ? "change name" : "add a name"}
      </button>
    </p>
  );
}
