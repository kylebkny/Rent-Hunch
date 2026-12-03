import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { describeDbError } from "@/lib/db-error";
import { parseSeed } from "@/lib/seed";
import { fetchAll } from "@/lib/supabase/fetch-all";

export const maxDuration = 60;

/**
 * One-time Leasing-OS seed upload (CSV or JSON from the export query shown
 * in the admin). Rows land as off-market EXR drafts; the daily refill vets
 * and queues them. Units already known by EXR link are skipped, so a second
 * upload of the same file is harmless.
 */
export async function POST(request: Request) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let text: string;
  try {
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Attach the exported CSV or JSON file" }, { status: 400 });
    }
    text = await file.text();
  } catch {
    return NextResponse.json({ error: "Could not read the upload" }, { status: 400 });
  }

  let parsed;
  try {
    parsed = parseSeed(text);
  } catch (e) {
    return NextResponse.json(
      { error: `Couldn't parse the file: ${e instanceof Error ? e.message : "unknown error"}` },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  const known = await fetchAll<{ exr_listing_url: string }>((from, to) =>
    admin.from("listings").select("exr_listing_url").not("exr_listing_url", "is", null).order("id").range(from, to)
  );
  const knownUrls = new Set(known.map((r) => r.exr_listing_url));
  const fresh = parsed.rows.filter((r) => !knownUrls.has(r.exr_listing_url));
  const alreadyHad = parsed.rows.length - fresh.length;

  let inserted = 0;
  for (let i = 0; i < fresh.length; i += 200) {
    const { data, error } = await admin
      .from("listings")
      .upsert(fresh.slice(i, i + 200), { onConflict: "exr_listing_url", ignoreDuplicates: true })
      .select("id");
    if (error) {
      console.error("[admin/import-seed] insert failed", error);
      return NextResponse.json(
        { error: describeDbError(error, "Could not import"), inserted },
        { status: 500 }
      );
    }
    inserted += data?.length ?? 0;
  }

  return NextResponse.json({
    ok: true,
    inserted,
    already_had: alreadyHad,
    skipped: parsed.skipped,
  });
}
