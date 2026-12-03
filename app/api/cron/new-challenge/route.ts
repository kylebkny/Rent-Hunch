import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendDailyPush } from "@/lib/push-server";
import { todayET } from "@/lib/dates";
import { ensureChallengeFor } from "@/lib/rollover";

// Picking on the spot may re-host photos.
export const maxDuration = 120;

/**
 * Daily rollover. Scheduled for 05:05 UTC (00:05 EST / 01:05 EDT) so the
 * ET date is already the new day in both seasons. The queue normally has
 * today scheduled; ensureChallengeFor falls back to picking one.
 */
export async function GET(request: Request) {
  if (request.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const admin = createAdminClient();
  const date = todayET();
  const result = await ensureChallengeFor(admin, date);
  if (!result) {
    console.error("[cron/new-challenge] no round available for", date);
    return NextResponse.json({ error: "No ready listings left to feature", date }, { status: 500 });
  }

  // Push only when this run created the round (a player may have beaten us).
  const pushed = result.created ? await sendDailyPush(admin, result.edition) : 0;
  return NextResponse.json({ ok: true, date, ...result, pushed });
}
