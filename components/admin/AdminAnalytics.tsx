"use client";

import { useEffect, useState } from "react";

interface ChallengeStat {
  edition: number;
  date: string;
  neighborhood: string;
  actual: number;
  crowd_avg: number;
  players: number;
  avg_score: number;
  delta_pct: number;
}
interface Data {
  overall: { players: number; games: number; avg_score: number };
  challenges: ChallengeStat[];
}

export function AdminAnalytics() {
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/admin/analytics")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        setData(d);
        setLoading(false);
      });
  }, []);

  if (loading) return <p className="text-pub-muted text-sm">Loading…</p>;
  if (!data || data.challenges.length === 0) {
    return (
      <div className="rounded-3xl bg-pub-ink text-pub-bg p-8 text-center shadow-2xl shadow-pub-ink/15">
        <p className="text-panel-2">No plays yet. Stats appear once people start guessing.</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-3 gap-3">
        <Stat label="Players" value={data.overall.players.toLocaleString()} />
        <Stat label="Games played" value={data.overall.games.toLocaleString()} />
        <Stat label="Avg score" value={`${data.overall.avg_score}`} />
      </div>

      <section className="rounded-3xl bg-pub-ink text-pub-bg p-5 shadow-2xl shadow-pub-ink/15 flex flex-col gap-3">
        <p className="eyebrow">Per day · crowd vs. actual</p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-panel-2">
                <th className="py-2 pr-3 font-medium">#</th>
                <th className="py-2 pr-3 font-medium">Neighborhood</th>
                <th className="py-2 pr-3 font-medium text-right">Actual</th>
                <th className="py-2 pr-3 font-medium text-right">Crowd</th>
                <th className="py-2 pr-3 font-medium text-right">Read</th>
                <th className="py-2 pr-3 font-medium text-right">Players</th>
                <th className="py-2 font-medium text-right">Avg</th>
              </tr>
            </thead>
            <tbody>
              {data.challenges.map((c) => (
                <tr key={c.edition} className="border-t border-panel-rule">
                  <td className="py-2 pr-3 tabular-nums text-panel-2">{c.edition}</td>
                  <td className="py-2 pr-3">{c.neighborhood}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">${c.actual.toLocaleString()}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">${c.crowd_avg.toLocaleString()}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">
                    <span className={c.delta_pct > 0 ? "text-pub-bg font-semibold" : c.delta_pct < 0 ? "text-pub-bg" : "text-panel-2"}>
                      {c.delta_pct > 0 ? "+" : ""}{c.delta_pct}%
                    </span>
                  </td>
                  <td className="py-2 pr-3 text-right tabular-nums text-panel-2">{c.players}</td>
                  <td className="py-2 text-right tabular-nums">{c.avg_score}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-panel-2">
          <span className="font-semibold">+%</span> = crowd guessed higher than actual (thinks it&apos;s pricier);{" "}
          <span className="text-pub-bg">−%</span> = guessed lower (thinks it&apos;s cheaper).
        </p>
      </section>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl bg-pub-ink text-pub-bg p-4 text-center shadow-lg shadow-pub-ink/10">
      <div className="eyebrow">{label}</div>
      <div className="text-2xl font-bold tabular-nums mt-1">{value}</div>
    </div>
  );
}
