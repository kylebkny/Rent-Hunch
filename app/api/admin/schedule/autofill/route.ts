import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { refillQueue } from "@/lib/queue/run";

export const maxDuration = 300;

/** "Refill now": the same job the daily cron runs. */
export async function POST() {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const result = await refillQueue(createAdminClient());
  return NextResponse.json({ ok: true, ...result });
}
