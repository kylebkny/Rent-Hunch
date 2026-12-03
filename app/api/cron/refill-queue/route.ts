import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { refillQueue } from "@/lib/queue/run";

// Re-hosting photos for up to ~30 new rounds on a first fill.
export const maxDuration = 300;

/** Daily: keep 30 days of rounds scheduled; email Kyle under 14. */
export async function GET(request: Request) {
  if (request.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const result = await refillQueue(createAdminClient());
  console.log("[cron/refill-queue]", JSON.stringify(result));
  return NextResponse.json({ ok: true, ...result });
}
