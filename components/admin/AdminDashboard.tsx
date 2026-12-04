"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AddressAutocomplete,
  geocodeAddress,
  type ResolvedAddress,
} from "@/components/admin/AddressAutocomplete";
import { deriveTransit } from "@/lib/transit";
import {
  AMENITY_OPTIONS,
  BATH_OPTIONS,
  BED_OPTIONS,
  BOROUGHS,
  NYC_NEIGHBORHOODS,
  formatBedsBaths,
} from "@/lib/listing-options";
import { resolveNeighborhood } from "@/lib/neighborhood-canon";
import { isExrBrokerage } from "@/lib/credit";
import { SEED_EXPORT_SQL } from "@/lib/seed";
import { CATEGORIES, CATEGORY_LABEL, isWildcard, type Category } from "@/lib/category";

interface Listing {
  id: string;
  neighborhood: string;
  city: string;
  beds: number;
  baths: number;
  sqft: number | null;
  amenities: string[];
  transit: string;
  nearby: string | null;
  actual_rent: number;
  photos: string[];
  listing_url: string | null;
  address: string | null;
  lat: number | null;
  lng: number | null;
  exr_listing_url: string | null;
  source: "manual" | "exr" | "exr_archive" | "streeteasy";
  review_status: "draft" | "ready";
  status: "active" | "used";
  is_off_market: boolean;
  listing_brokerage: string | null;
  permission_received: boolean;
  rent_kind: "listed" | "leased";
  removed_at: string | null;
  removal_reason: string | null;
  needs_attention: string[] | null;
  category: Category | null;
}

const ATTENTION_LABEL: Record<string, string> = {
  missing_photo: "no photo",
  missing_rent: "no rent",
  missing_brokerage: "no brokerage",
  photo_unreachable: "photo unreachable",
  few_photos: "under 5 photos",
};

type Filter = "all" | "exr" | "manual" | "drafts" | "ready" | "wild";

const EMPTY_FORM = {
  neighborhood: "",
  city: "Brooklyn",
  beds: "1",
  baths: "1",
  sqft: "",
  transit: "",
  nearby: "",
  actual_rent: "",
  listing_url: "",
  listing_brokerage: "",
};


/**
 * A select whose value came from data (an import, an older row) may not match
 * any preset option, which renders as a blank dropdown and quietly loses the
 * value. This appends the current value as an option when it's missing.
 */
function withCurrent(
  options: { value: number; label: string }[],
  current: string,
  label: (v: number) => string
): { value: number; label: string }[] {
  const n = Number(current);
  if (!current || !Number.isFinite(n) || options.some((o) => o.value === n)) return options;
  return [...options, { value: n, label: label(n) }].sort((a, b) => a.value - b.value);
}

export function AdminDashboard({ adminEmail }: { adminEmail: string }) {
  const [listings, setListings] = useState<Listing[]>([]);
  const [filter, setFilter] = useState<Filter>("all");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState({ ...EMPTY_FORM });
  const [amenities, setAmenities] = useState<string[]>([]);
  const [customAmenity, setCustomAmenity] = useState("");
  const [photos, setPhotos] = useState<string[]>([]);
  const [geo, setGeo] = useState<{ address: string; lat: number | null; lng: number | null }>({
    address: "",
    lat: null,
    lng: null,
  });
  const [schedule, setSchedule] = useState<{
    has_today: boolean;
    pool_count?: number;
    runway_days?: number;
    days_queued?: number;
    attention?: Record<string, number>;
    wildcards_ready?: number;
    wednesdays_without_wildcard?: string[];
    today_listing?: { listing_id: string; label: string } | null;
    scheduled: { challenge_date: string; listing_id: string; label: string }[];
  }>({ has_today: false, scheduled: [] });
  const [schedListing, setSchedListing] = useState("");
  const [schedDate, setSchedDate] = useState("");
  const [autofilling, setAutofilling] = useState(false);
  const [importUrl, setImportUrl] = useState("");
  const [importHtml, setImportHtml] = useState("");
  const [showPaste, setShowPaste] = useState(false);
  const [importing, setImporting] = useState(false);
  const [fixingTransit, setFixingTransit] = useState(false);
  const [backfillingYearBuilt, setBackfillingYearBuilt] = useState(false);
  const [importDiag, setImportDiag] = useState<string | null>(null);
  const [tomorrow] = useState(() => new Date(Date.now() + 86_400_000).toISOString().slice(0, 10));
  const [syncing, setSyncing] = useState(false);
  const [enriching, setEnriching] = useState(false);
  const [search, setSearch] = useState("");
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [permission, setPermission] = useState(false);
  const [offMarket, setOffMarket] = useState(true);
  const [category, setCategory] = useState<Category>("everyday");
  const [importSource, setImportSource] = useState<"manual" | "streeteasy">("manual");
  const [seedUploading, setSeedUploading] = useState(false);

  const load = useCallback(async () => {
    const [r1, r2] = await Promise.all([
      fetch("/api/admin/listings"),
      fetch("/api/admin/schedule"),
    ]);
    if (r1.ok) setListings((await r1.json()).listings ?? []);
    if (r2.ok) setSchedule(await r2.json());
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- on-mount data fetch
    load();
  }, [load]);

  const filtered = useMemo(() => {
    const byFilter =
      filter === "exr" ? listings.filter((l) => l.source === "exr" || l.source === "exr_archive")
      : filter === "manual" ? listings.filter((l) => l.source === "manual")
      : filter === "drafts" ? listings.filter((l) => l.review_status === "draft")
      : filter === "ready" ? listings.filter((l) => l.review_status === "ready")
      : filter === "wild" ? listings.filter((l) => isWildcard(l.category))
      : listings;
    const q = search.trim().toLowerCase();
    if (!q) return byFilter;
    return byFilter.filter(
      (l) =>
        l.neighborhood.toLowerCase().includes(q) ||
        (l.address ?? "").toLowerCase().includes(q)
    );
  }, [listings, filter, search]);

  const counts = useMemo(
    () => ({
      exr: listings.filter((l) => l.source === "exr" || l.source === "exr_archive").length,
      drafts: listings.filter((l) => l.review_status === "draft").length,
      photoless: listings.filter(
        (l) => (l.source === "exr" || l.source === "exr_archive") && !l.removed_at && l.photos.length < 5
      ).length,
    }),
    [listings]
  );

  function setField(key: keyof typeof EMPTY_FORM, value: string) {
    setForm((f) => {
      const next = { ...f, [key]: value };
      if (key === "neighborhood" && (!f.transit || f.transit === deriveTransit(f.neighborhood))) {
        next.transit = deriveTransit(value);
      }
      return next;
    });
  }

  function toggleAmenity(a: string) {
    setAmenities((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  }

  function addCustomAmenity() {
    const a = customAmenity.trim();
    if (a && !amenities.includes(a)) setAmenities((prev) => [...prev, a]);
    setCustomAmenity("");
  }

  function resetForm() {
    setEditingId(null);
    setForm({ ...EMPTY_FORM });
    setAmenities([]);
    setPhotos([]);
    setCustomAmenity("");
    setGeo({ address: "", lat: null, lng: null });
    setImportUrl("");
    setImportHtml("");
    setShowPaste(false);
    setPermission(false);
    setOffMarket(true);
    setCategory("everyday");
    setImportSource("manual");
  }

  /**
   * Merge a geocode into the form. The neighborhood goes through
   * resolveNeighborhood: a canonical geocoded name wins, otherwise the page's
   * (or typed) value is kept — never blanked, never replaced by a raw
   * Google sub-locality that isn't one of ours.
   */
  function handleResolved(r: ResolvedAddress, pageNeighborhood?: string | null): string {
    const { value } = resolveNeighborhood({
      geocoded: r.neighborhood,
      page: pageNeighborhood !== undefined ? pageNeighborhood : form.neighborhood,
    });
    setForm((f) => {
      return {
      ...f,
      neighborhood: value ?? f.neighborhood,
      city: r.borough && BOROUGHS.includes(r.borough) ? r.borough : f.city,
      transit: r.transit ?? f.transit,
      };
    });
    setGeo({ address: r.address, lat: r.lat, lng: r.lng });
    return value ?? "";
  }

  /** Paste a StreetEasy link → fill as much of the form as we can read. */
  async function importFromStreetEasy() {
    const url = importUrl.trim();
    if (!url && !importHtml.trim()) return;
    setImporting(true);
    setMessage(null);

    setImportDiag(null);
    const res = await fetch("/api/admin/import-streeteasy", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url, html: importHtml.trim() || undefined }),
    });
    const d = await res.json();
    if (!res.ok) {
      setImporting(false);
      setMessage(d.error ?? "Could not import that link.");
      return;
    }
    if (Array.isArray(d.attempts) && d.attempts.length > 0) {
      setImportDiag(
        d.attempts
          .map(
            (a: { agent: string; status: number | string; bytes: number; verdict: string }) =>
              `${a.agent}: ${a.verdict} (status ${a.status}, ${a.bytes} bytes)`
          )
          .join("\n")
      );
    }

    const l = d.listing;
    setImportSource("streeteasy");
    const pageNeighborhood = resolveNeighborhood({ page: l.neighborhood }).value;
    let finalNeighborhood: string = pageNeighborhood ?? form.neighborhood;
    setForm((f) => ({
      ...f,
      neighborhood: pageNeighborhood ?? f.neighborhood,
      listing_brokerage: l.brokerage ?? f.listing_brokerage,
      city: l.city && BOROUGHS.includes(l.city) ? l.city : f.city,
      beds: l.beds != null ? String(l.beds) : f.beds,
      baths: l.baths != null ? String(l.baths) : f.baths,
      sqft: l.sqft != null ? String(l.sqft) : f.sqft,
      actual_rent: l.actual_rent != null ? String(l.actual_rent) : f.actual_rent,
      transit: l.transit || f.transit,
      listing_url: l.listing_url ?? f.listing_url,
    }));
    if (l.amenities?.length) setAmenities((a) => Array.from(new Set([...a, ...l.amenities])));
    if (l.photos?.length) setPhotos((p) => Array.from(new Set([...p, ...l.photos])));
    if (l.address) setGeo({ address: l.address, lat: null, lng: null });

    // Geocode the address so neighborhood / nearest train / lat-lng are exact,
    // rather than trusting whatever the page copy said.
    let geocoded = false;
    if (l.geocode_address) {
      const r = await geocodeAddress(l.geocode_address);
      if (r) {
        geocoded = true;
        finalNeighborhood =
          handleResolved({ ...r, address: l.address ?? r.address }, pageNeighborhood ?? form.neighborhood) ||
          finalNeighborhood;
      }
    }

    setImporting(false);
    // Name the values, not just the field names — "filled neighborhood" is
    // impossible to tell apart from a field that stayed blank.
    const parts: string[] = [];
    if (l.address) parts.push(`address “${l.address}”`);
    // Report what's actually in the field now, not what the server parsed.
    if (finalNeighborhood) parts.push(`neighborhood “${finalNeighborhood}”`);
    if (l.brokerage) parts.push(`brokerage “${l.brokerage}”`);
    if (l.city) parts.push(`borough “${l.city}”`);
    if (l.actual_rent != null) parts.push(`rent $${Number(l.actual_rent).toLocaleString()}`);
    if (l.beds != null) parts.push(`${l.beds} bed`);
    if (l.baths != null) parts.push(`${l.baths} bath`);
    if (l.sqft != null) parts.push(`${l.sqft} sqft`);
    if (l.photos?.length) parts.push(`${l.photos.length} photos`);
    if (geocoded) parts.push("nearest train", "map pin");
    const filledText = parts.length > 0 ? `Filled ${parts.join(", ")}.` : "Filled nothing.";
    const geoNote =
      !geocoded && l.geocode_address
        ? " Couldn't place the address on the map, so there's no pin or walk-time — everything else still saves."
        : "";
    setMessage(`${filledText} ${d.note ?? ""}${geoNote}`.trim());
    if (d.blocked) setShowPaste(true);
  }

  function startEdit(l: Listing) {
    setEditingId(l.id);
    setForm({
      neighborhood: l.neighborhood,
      city: l.city,
      // Normalize to the canonical option value ("1", "1.5") — a numeric
      // column can come back as "1.0", which matches no option and would
      // render the dropdown blank.
      beds: String(Number(l.beds)),
      baths: String(Number(l.baths)),
      sqft: l.sqft != null ? String(l.sqft) : "",
      transit: l.transit,
      nearby: l.nearby ?? "",
      actual_rent: String(l.actual_rent),
      listing_url: l.listing_url ?? "",
      listing_brokerage: l.listing_brokerage ?? "",
    });
    setPermission(l.permission_received);
    setOffMarket(l.is_off_market);
    setCategory(l.category ?? "everyday");
    setImportSource(l.source === "streeteasy" ? "streeteasy" : "manual");
    setAmenities(l.amenities ?? []);
    setPhotos(l.photos ?? []);
    setGeo({ address: l.address ?? "", lat: l.lat ?? null, lng: l.lng ?? null });
    setMessage(null);
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  }

  /** Jump straight to editing a listing by id — e.g. from the Schedule panel,
   *  without hunting for it in the list below. */
  function editListingById(id: string) {
    const l = listings.find((x) => x.id === id);
    if (l) startEdit(l);
    else setMessage("Couldn't find that listing — try refreshing.");
  }

  async function handleUpload(files: FileList | null) {
    if (!files || files.length === 0) return;
    setUploading(true);
    setMessage(null);
    for (const file of Array.from(files)) {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/admin/upload", { method: "POST", body: fd });
      if (res.ok) {
        const { url } = await res.json();
        setPhotos((p) => [...p, url]);
      } else {
        setMessage("A photo failed to upload.");
      }
    }
    setUploading(false);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    const payload = {
      neighborhood: form.neighborhood,
      city: form.city,
      beds: Number(form.beds),
      baths: Number(form.baths),
      sqft: form.sqft ? Number(form.sqft) : null,
      amenities,
      transit: form.transit,
      nearby: form.nearby,
      actual_rent: Number(form.actual_rent),
      photos,
      listing_url: form.listing_url,
      address: geo.address || null,
      lat: geo.lat,
      lng: geo.lng,
      listing_brokerage: form.listing_brokerage,
      permission_received: permission,
      category,
      ...(editingId ? {} : { is_off_market: offMarket, source: importSource }),
    };
    if (!form.listing_brokerage.trim()) {
      setSaving(false);
      setMessage("Listing brokerage is required — use “EXR” for our own listings.");
      return;
    }
    const res = editingId
      ? await fetch(`/api/admin/listings/${editingId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        })
      : await fetch("/api/admin/listings", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
    setSaving(false);
    if (res.ok) {
      setMessage(editingId ? "Listing updated." : "Listing saved.");
      resetForm();
      load();
    } else {
      setMessage((await res.json()).error ?? "Could not save.");
    }
  }

  async function patchListing(id: string, patch: Partial<Listing> & { confirm_leased?: boolean }) {
    const res = await fetch(`/api/admin/listings/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    if (res.ok) {
      load();
      return;
    }
    const d = await res.json();
    // Another broker's listing: flipping it off-market is a claim that it has
    // leased, which is what takes it outside 19 NYCRR 175.25.
    if (res.status === 409 && d.needs_confirm_leased) {
      if (window.confirm(`${d.error ?? "This is another broker's listing."}\n\nConfirm the unit has leased or is off the market?`)) {
        await patchListing(id, { ...patch, confirm_leased: true });
      }
      return;
    }
    setMessage(d.error ?? "Update failed.");
  }

  async function approve(l: Listing) {
    const other = !isExrBrokerage(l.listing_brokerage);
    if (other && !l.is_off_market && !l.permission_received) {
      if (!window.confirm(`${l.listing_brokerage ?? "Unknown broker"}'s listing is still marked on-market and has no permission on file. Approving marks it leased/off-market. Has it leased?`)) return;
      await patchListing(l.id, { review_status: "ready", is_off_market: true, confirm_leased: true });
      return;
    }
    if (!window.confirm("Approve this listing for the game? Its rent will be shown publicly once it's featured.")) return;
    await patchListing(l.id, { review_status: "ready", is_off_market: l.is_off_market || !other });
  }

  async function takedown(l: Listing) {
    const reason = window.prompt(
      "Take this listing down? Photos and the listing link are blanked everywhere, including past rounds; guesses and scores stay.\n\nReason (e.g. “owner request”):",
      "owner request"
    );
    if (reason === null) return;
    const res = await fetch(`/api/admin/listings/${l.id}/takedown`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason: reason.trim() || "owner request" }),
    });
    const d = await res.json().catch(() => ({}));
    if (res.ok) {
      setMessage("Taken down. Photos and link removed; its scheduled dates were cleared — hit Refill now to backfill them.");
      if (editingId === l.id) resetForm();
      load();
    } else setMessage(d.error ?? "Takedown failed.");
  }

  async function uploadSeed(file: File | null) {
    if (!file) return;
    setSeedUploading(true);
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch("/api/admin/import-seed", { method: "POST", body: fd });
    const d = await res.json().catch(() => ({}));
    setSeedUploading(false);
    if (res.ok) {
      const skipped = Object.entries((d.skipped ?? {}) as Record<string, number>)
        .map(([why, n]) => `${n} ${why}`)
        .join(", ");
      setMessage(
        `Seed: ${d.inserted ?? 0} added as drafts, ${d.already_had ?? 0} already here` +
          (skipped ? `, skipped ${skipped}` : "") +
          ". Run Refill now to vet and queue them."
      );
      load();
    } else setMessage(d.error ?? "Seed upload failed.");
  }

  async function setAsToday(id: string, replace = false) {
    const res = await fetch("/api/admin/challenge", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ listing_id: id, replace }),
    });
    const data = await res.json();
    if (res.ok) {
      setMessage(`Now live as #${data.edition}.`);
      load();
      return;
    }
    // Today already has a challenge — offer to replace it.
    if (res.status === 409 && data.replaceable) {
      if (window.confirm("Today already has a challenge. Replace it? This clears today's plays for the current one.")) {
        setAsToday(id, true);
      }
      return;
    }
    setMessage(data.error ?? "Failed.");
  }

  async function remove(id: string) {
    const res = await fetch(`/api/admin/listings/${id}`, { method: "DELETE" });
    if (res.ok) {
      if (editingId === id) resetForm();
      load();
    } else setMessage((await res.json()).error ?? "Delete failed.");
  }

  async function addSchedule() {
    if (!schedListing || !schedDate) return;
    const res = await fetch("/api/admin/schedule", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ listing_id: schedListing, challenge_date: schedDate }),
    });
    const d = await res.json();
    setMessage(res.ok ? `Scheduled for ${schedDate}.` : d.error ?? "Could not schedule.");
    if (res.ok) {
      setSchedListing("");
      setSchedDate("");
      load();
    }
  }

  async function removeSchedule(date: string) {
    const res = await fetch(`/api/admin/schedule?date=${date}`, { method: "DELETE" });
    if (res.ok) load();
    else setMessage((await res.json()).error ?? "Could not unschedule.");
  }

  /** Backfill train lines onto older clues that only named a station. */
  async function fixTransit() {
    setFixingTransit(true);
    const res = await fetch("/api/admin/fix-transit", { method: "POST" });
    const d = await res.json();
    setFixingTransit(false);
    if (res.ok) {
      setMessage(
        d.fixed > 0
          ? `Added train lines to ${d.fixed} of ${d.scanned} listings.`
          : "All train clues already name their lines."
      );
      load();
    } else {
      setMessage(d.error ?? "Could not fix train clues.");
    }
  }

  /** Backfill year_built (NYC PLUTO) onto listings that predate the feature. */
  async function backfillYearBuilt() {
    setBackfillingYearBuilt(true);
    const res = await fetch("/api/admin/backfill-year-built", { method: "POST" });
    const d = await res.json();
    setBackfillingYearBuilt(false);
    if (res.ok) {
      setMessage(
        d.filled > 0
          ? `Added year built to ${d.filled} of ${d.scanned} listings.`
          : "No PLUTO matches found for listings missing a year built."
      );
      load();
    } else {
      setMessage(d.error ?? "Could not backfill year built.");
    }
  }

  async function autofillSchedule() {
    setAutofilling(true);
    const res = await fetch("/api/admin/schedule/autofill", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    });
    const d = await res.json();
    setAutofilling(false);
    if (res.ok) {
      setMessage(
        `Queued ${d.filled} new day${d.filled === 1 ? "" : "s"}; ${d.days_queued} day${d.days_queued === 1 ? "" : "s"} covered now` +
          (d.vetted ? `, ${d.vetted} archive listing${d.vetted === 1 ? "" : "s"} auto-vetted` : "") +
          (d.stopped_early ? ". Ran out of time — run again to continue." : ".")
      );
      load();
    } else {
      setMessage(d.error ?? "Could not auto-fill.");
    }
  }

  async function syncExr() {
    setSyncing(true);
    setMessage("Syncing EXR… this can take up to a minute.");
    try {
      const res = await fetch("/api/admin/sync-exr", { method: "POST" });
      const d = await res.json();
      if (!res.ok) {
        setMessage(d.error ?? "Sync failed.");
        return;
      }
      if (d.empty) {
        setMessage("Sync ran but found no listings (EXR markup may have changed, or the request was blocked).");
      } else {
        setMessage(
          `EXR sync: ${d.inserted} new draft(s), ${d.updated} updated, ${d.markedOffMarket} newly off-market — ${d.scraped} seen, ${d.skipped} skipped.`
        );
      }
      load();
    } catch {
      setMessage("Sync failed (timed out?). Try again.");
    } finally {
      setSyncing(false);
    }
  }

  async function backfillPhotos() {
    setEnriching(true);
    setMessage("Backfilling photos… up to a minute.");
    try {
      const res = await fetch("/api/admin/enrich-exr", { method: "POST" });
      const d = await res.json();
      if (!res.ok) {
        setMessage(d.error ?? "Backfill failed.");
        return;
      }
      setMessage(
        d.updated > 0
          ? `Filled out ${d.updated} gallery(ies). ${d.remaining} still under 5 photos — run again to continue (some old pages are gone for good).`
          : d.remaining === 0
            ? "Every EXR listing has at least 5 photos."
            : "No new photos this pass — those pages may be gone, or EXR markup changed."
      );
      load();
    } catch {
      setMessage("Backfill failed (timed out?). Try again.");
    } finally {
      setEnriching(false);
    }
  }

  const eligible = useMemo(
    () =>
      listings.filter(
        (l) =>
          l.status === "active" &&
          !l.removed_at &&
          l.review_status === "ready" &&
          (l.is_off_market || l.permission_received)
      ),
    [listings]
  );

  const shownAmenities = useMemo(
    () => [...AMENITY_OPTIONS, ...amenities.filter((a) => !AMENITY_OPTIONS.includes(a))],
    [amenities]
  );

  return (
    <main className="w-full max-w-3xl mx-auto px-4 py-10 flex flex-col gap-8">
      <header className="flex items-end justify-between">
        <div>
          <p className="eyebrow">Admin · {adminEmail}</p>
          <h1 className="text-h2 leading-none text-pub-ink">Listings</h1>
        </div>
        <Link href="/admin/analytics" className="text-sm text-pub-muted hover:text-pub-ink underline">Analytics →</Link>
      </header>

      {message && <p className="rounded-xl bg-pub-ink text-pub-bg px-4 py-2.5 text-sm">{message}</p>}

      <section className="rounded-3xl bg-pub-ink text-pub-bg p-6 flex flex-col gap-4 shadow-2xl shadow-pub-ink/15">
        <div className="flex items-center justify-between gap-3">
          <p className="eyebrow">Schedule</p>
          {schedule.days_queued != null && (
            <span
              className={`text-xs font-semibold rounded-full px-3 py-1 tabular-nums ${
                schedule.days_queued >= 14 ? "bg-panel-soft text-pub-bg" : "border border-gold text-pub-bg"
              }`}
            >
              {schedule.days_queued} day{schedule.days_queued === 1 ? "" : "s"} queued
              {schedule.days_queued < 14 ? " · low" : ""}
            </span>
          )}
        </div>
        <p className="text-xs text-panel-2">
          Wild cards ready: {schedule.wildcards_ready ?? 0}
          {(schedule.wednesdays_without_wildcard ?? []).length > 0 && (
            <span className="text-pub-bg font-semibold">
              {" "}· no wild card for {(schedule.wednesdays_without_wildcard ?? []).join(", ")}
            </span>
          )}
        </p>
        {schedule.attention && Object.keys(schedule.attention).length > 0 && (
          <p className="text-xs text-panel-2">
            Held back:{" "}
            {Object.entries(schedule.attention)
              .map(([k, n]) => `${n} ${ATTENTION_LABEL[k] ?? k}`)
              .join(" · ")}
          </p>
        )}
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm text-panel-2">
            {schedule.pool_count ?? 0} ready listing{(schedule.pool_count ?? 0) === 1 ? "" : "s"} in the pool ·{" "}
            {schedule.scheduled.length} queued ahead
          </p>
          <button
            type="button"
            onClick={autofillSchedule}
            disabled={autofilling}
            className="rounded-full border border-panel-rule text-pub-bg px-4 py-1.5 text-sm font-medium shrink-0 hover:border-pub-bg transition disabled:opacity-50"
          >
            {autofilling ? "Refilling…" : "Refill now"}
          </button>
        </div>
        {!schedule.has_today && (
          <p className="text-sm font-semibold text-pub-bg border-l-2 border-gold pl-3">No round is set for today. It will be picked on first load, or use “Set as today” below.</p>
        )}
        {schedule.has_today && schedule.today_listing && (
          <div className="flex items-center justify-between gap-3 rounded-xl bg-panel-soft px-3 py-2 text-sm">
            <span className="min-w-0">
              <span className="font-semibold">Today</span>{" "}
              <span className="text-panel-2">· {schedule.today_listing.label}</span>
            </span>
            <button
              onClick={() => editListingById(schedule.today_listing!.listing_id)}
              className="text-xs underline shrink-0"
            >
              Edit
            </button>
          </div>
        )}
        {schedule.scheduled.length === 0 ? (
          <p className="text-sm text-panel-2">Nothing scheduled ahead. Queue upcoming days below.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-panel-rule text-sm">
            {schedule.scheduled.map((s) => (
              <li key={s.challenge_date} className="flex items-center justify-between py-2 gap-3">
                <span className="min-w-0">
                  <span className="font-semibold tabular-nums">{s.challenge_date}</span>{" "}
                  <span className="text-panel-2">· {s.label}</span>
                </span>
                <span className="flex items-center gap-3 shrink-0">
                  <button onClick={() => editListingById(s.listing_id)} className="text-xs underline">
                    Edit
                  </button>
                  <a
                    href={`/api/admin/export/${s.listing_id}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs underline"
                  >
                    Post image
                  </a>
                  <a
                    href={`/api/admin/export/${s.listing_id}?format=story`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs underline"
                  >
                    Story
                  </a>
                  <button onClick={() => removeSchedule(s.challenge_date)} className="text-xs text-panel-2 underline">
                    Remove
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
        {eligible.length === 0 ? (
          <p className="text-sm text-panel-2">
            No featurable listings yet. Approve a listing below (<span className="font-medium text-pub-bg">Approve for game</span>) to schedule it.
          </p>
        ) : (
          <div className="flex flex-col sm:flex-row gap-2">
            <select value={schedListing} onChange={(e) => setSchedListing(e.target.value)} className={inputClass}>
              <option value="">Choose a listing…</option>
              {eligible.map((l) => (
                <option key={l.id} value={l.id}>
                  {(l.address ? `${l.address} — ` : "") + l.neighborhood} · {formatBedsBaths(l.beds, l.baths)} · ${l.actual_rent.toLocaleString()}
                </option>
              ))}
            </select>
            <input type="date" value={schedDate} min={tomorrow} onChange={(e) => setSchedDate(e.target.value)} className={inputClass} />
            <button type="button" onClick={addSchedule} disabled={!schedListing || !schedDate} className="rounded-full bg-pub-bg text-pub-ink px-5 py-2 text-sm font-medium shrink-0 disabled:opacity-50">
              Schedule
            </button>
          </div>
        )}
      </section>

      <form onSubmit={handleSubmit} className="rounded-3xl bg-pub-ink text-pub-bg p-6 flex flex-col gap-4 shadow-2xl shadow-pub-ink/15">
        <div className="flex items-center justify-between">
          <p className="eyebrow">{editingId ? "Edit listing" : "New listing"}</p>
          {editingId && (
            <button type="button" onClick={resetForm} className="text-xs text-panel-2 underline">
              Cancel edit
            </button>
          )}
        </div>

        <div className="rounded-2xl bg-panel-soft p-4 flex flex-col gap-2">
          <span className="eyebrow">Import from StreetEasy</span>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              value={importUrl}
              onChange={(e) => setImportUrl(e.target.value)}
              placeholder="https://streeteasy.com/building/…"
              className={inputClass}
            />
            <button
              type="button"
              onClick={importFromStreetEasy}
              disabled={importing || (!importUrl.trim() && !importHtml.trim())}
              className="rounded-full bg-pub-bg text-pub-ink px-5 py-2 text-sm font-medium shrink-0 disabled:opacity-50"
            >
              {importing ? "Importing…" : "Import"}
            </button>
          </div>
          <button
            type="button"
            onClick={() => setShowPaste((v) => !v)}
            className="text-xs text-panel-2 underline self-start"
          >
            {showPaste ? "Hide paste box" : "StreetEasy blocked it? Paste the page instead"}
          </button>
          {showPaste && (
            <>
              <p className="text-xs text-panel-2">
                Open the listing, select all (⌘A) and copy (⌘C), then paste here — plain
                text is enough for rent, beds, baths, sqft and amenities. Pasting the page
                source instead (right-click → View Page Source) also gets the photos.
              </p>
              <textarea
                value={importHtml}
                onChange={(e) => setImportHtml(e.target.value)}
                rows={4}
                placeholder="Paste the listing page here…"
                className={`${inputClass} font-mono text-xs`}
              />
            </>
          )}
          {importDiag && (
            <details className="text-xs text-panel-2">
              <summary className="cursor-pointer underline">What the fetch got back</summary>
              <pre className="mt-1 whitespace-pre-wrap font-mono">{importDiag}</pre>
            </details>
          )}
        </div>

        <AddressAutocomplete onResolve={handleResolved} />
        <Field label="Address (internal — never shown as a clue)">
          <input
            value={geo.address}
            onChange={(e) => setGeo((g) => ({ ...g, address: e.target.value }))}
            placeholder="Filled by the search above or a StreetEasy import"
            className={inputClass}
          />
          <p className="mt-1 text-xs text-panel-2">
            {geo.lat != null && geo.lng != null
              ? "📍 Geocoded — map pin saved."
              : geo.address
                ? "No map pin yet (couldn't geocode) — the address still saves."
                : "\u00A0"}
          </p>
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Neighborhood" required>
            <input
              list="neighborhoods"
              required
              value={form.neighborhood}
              onChange={(e) => setField("neighborhood", e.target.value)}
              className={inputClass}
            />
            <datalist id="neighborhoods">
              {NYC_NEIGHBORHOODS.map((n) => <option key={n} value={n} />)}
            </datalist>
          </Field>
          <Field label="Borough">
            <select value={form.city} onChange={(e) => setField("city", e.target.value)} className={inputClass}>
              {BOROUGHS.map((b) => <option key={b} value={b}>{b}</option>)}
            </select>
          </Field>
          <Field label="Bedrooms" required>
            <select value={form.beds} onChange={(e) => setField("beds", e.target.value)} className={inputClass}>
              {withCurrent(BED_OPTIONS, form.beds, (v) => `${v} bed`).map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </Field>
          <Field label="Bathrooms" required>
            <select value={form.baths} onChange={(e) => setField("baths", e.target.value)} className={inputClass}>
              {withCurrent(BATH_OPTIONS, form.baths, (v) => `${v} bath`).map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </Field>
          <Field label="Rent ($/mo)" required>
            <input type="number" min={0} required value={form.actual_rent} onChange={(e) => setField("actual_rent", e.target.value)} className={inputClass} />
          </Field>
          <Field label="Sqft (optional)">
            <input type="number" min={0} value={form.sqft} onChange={(e) => setField("sqft", e.target.value)} className={inputClass} />
          </Field>
          <Field label="Nearest train" required>
            <input required value={form.transit} onChange={(e) => setField("transit", e.target.value)} placeholder="Auto-filled from neighborhood" className={inputClass} />
          </Field>
          <Field label="Nearby (places)">
            <input value={form.nearby} onChange={(e) => setField("nearby", e.target.value)} placeholder="McCarren Park, …" className={inputClass} />
          </Field>
        </div>

        <Field label="Listing link (optional — shown on the reveal)">
          <input value={form.listing_url} onChange={(e) => setField("listing_url", e.target.value)} placeholder="https://…" className={inputClass} />
        </Field>

        <Field label="Category (wild cards run on Wednesdays)">
          <select value={category} onChange={(e) => setCategory(e.target.value as Category)} className={inputClass}>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>
            ))}
          </select>
        </Field>

        <div className="rounded-2xl bg-panel-soft p-4 flex flex-col gap-3">
          <span className="eyebrow">Listing credit &amp; permission</span>
          <Field label="Listing brokerage" required>
            <input
              required
              value={form.listing_brokerage}
              onChange={(e) => setField("listing_brokerage", e.target.value)}
              placeholder="EXR, or the broker the listing credits"
              className={inputClass}
            />
          </Field>
          {form.listing_brokerage.trim() && !isExrBrokerage(form.listing_brokerage) && (
            <p className="text-xs text-panel-2">
              Shown to players as “Listing provided by {form.listing_brokerage.trim()}”.
            </p>
          )}
          {!editingId && (
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" checked={offMarket} onChange={(e) => setOffMarket(e.target.checked)} className="mt-1" />
              <span>Leased / off the market</span>
            </label>
          )}
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" checked={permission} onChange={(e) => setPermission(e.target.checked)} className="mt-1" />
            <span>
              Written permission from the listing broker
              <span className="block text-xs text-panel-2">
                Required before another broker’s active listing can be featured (19 NYCRR 175.25).
              </span>
            </span>
          </label>
        </div>

        <div className="flex flex-col gap-2">
          <span className="eyebrow">Amenities</span>
          <div className="flex flex-wrap gap-1.5">
            {shownAmenities.map((a) => {
              const on = amenities.includes(a);
              return (
                <button
                  key={a}
                  type="button"
                  onClick={() => toggleAmenity(a)}
                  className={`rounded-full px-3 py-1 text-sm border transition ${on ? "bg-pub-bg text-pub-ink border-pub-bg" : "border-panel-rule text-panel-2 hover:border-pub-bg"}`}
                >
                  {a}
                </button>
              );
            })}
          </div>
          <div className="flex gap-2">
            <input
              value={customAmenity}
              onChange={(e) => setCustomAmenity(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addCustomAmenity(); } }}
              placeholder="Add custom amenity"
              className={inputClass}
            />
            <button type="button" onClick={addCustomAmenity} className="rounded-xl border border-panel-rule px-4 text-sm shrink-0">Add</button>
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <span className="eyebrow">Photos</span>
          <div className="flex flex-wrap gap-2">
            {photos.map((url, i) => (
              <div key={i} className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={url} alt={`Photo ${i + 1}`} className="h-16 w-24 object-cover rounded-lg" />
                <button type="button" onClick={() => setPhotos((p) => p.filter((_, j) => j !== i))} className="absolute -top-1.5 -right-1.5 h-5 w-5 rounded-full bg-pub-bg text-pub-ink text-xs">✕</button>
              </div>
            ))}
            <label className="h-16 w-24 rounded-lg border border-dashed border-panel-rule flex items-center justify-center text-xs text-panel-2 cursor-pointer">
              {uploading ? "…" : "+ Add"}
              <input type="file" accept="image/*" multiple hidden onChange={(e) => handleUpload(e.target.files)} />
            </label>
          </div>
        </div>

        <button type="submit" disabled={saving || uploading} className="rounded-full bg-pub-bg text-pub-ink font-semibold py-3 hover:bg-pub-bg-soft transition disabled:opacity-50">
          {saving ? "Saving…" : editingId ? "Update listing" : "Save listing"}
        </button>
      </form>

      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <p className="eyebrow">Listings ({filtered.length})</p>
            <button
              onClick={syncExr}
              disabled={syncing}
              className="rounded-full bg-pub-ink/10 text-pub-ink text-xs px-3 py-1 hover:bg-pub-ink/20 transition disabled:opacity-50"
            >
              {syncing ? "Syncing EXR…" : "↻ Sync EXR now"}
            </button>
            {counts.photoless > 0 && (
              <button
                onClick={backfillPhotos}
                disabled={enriching}
                className="rounded-full bg-pub-ink/10 text-pub-ink text-xs px-3 py-1 hover:bg-pub-ink/20 transition disabled:opacity-50"
              >
                {enriching ? "Backfilling…" : `Backfill photos (${counts.photoless} under 5)`}
              </button>
            )}
            <button
              onClick={fixTransit}
              disabled={fixingTransit}
              className="rounded-full bg-pub-ink/10 text-pub-ink text-xs px-3 py-1 hover:bg-pub-ink/20 transition disabled:opacity-50"
            >
              {fixingTransit ? "Fixing…" : "Add train lines"}
            </button>
            <button
              onClick={backfillYearBuilt}
              disabled={backfillingYearBuilt}
              className="rounded-full bg-pub-ink/10 text-pub-ink text-xs px-3 py-1 hover:bg-pub-ink/20 transition disabled:opacity-50"
            >
              {backfillingYearBuilt ? "Backfilling…" : "Backfill year built"}
            </button>
          </div>
          <div className="flex gap-1 text-xs">
            {(["all", "exr", "manual", "drafts", "ready", "wild"] as Filter[]).map((f) => (
              <button
                key={f}
                onClick={() => setFilter(f)}
                className={`rounded-full px-3 py-1 transition ${filter === f ? "bg-pub-ink text-pub-bg" : "bg-pub-ink/10 text-pub-ink hover:bg-pub-ink/20"}`}
              >
                {f === "exr" ? `EXR (${counts.exr})` : f === "drafts" ? `Drafts (${counts.drafts})` : f === "wild" ? "Wild cards" : f[0].toUpperCase() + f.slice(1)}
              </button>
            ))}
          </div>
        </div>

        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search neighborhood or address…"
          className="w-full rounded-full bg-pub-ink/10 text-pub-ink placeholder:text-pub-muted px-4 py-2 text-sm focus:outline-none"
        />

        {filtered.slice(0, 60).map((l) => {
          const viewUrl = l.listing_url || l.exr_listing_url;
          const featurable = !l.removed_at && l.review_status === "ready" && (l.is_off_market || l.permission_received);
          return (
          <div key={l.id} className="rounded-2xl bg-pub-ink text-pub-bg p-4 flex gap-3 items-center shadow-lg shadow-pub-ink/10">
            {l.photos[0] ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={l.photos[0]} alt="" className="h-16 w-24 object-cover rounded-lg shrink-0" />
            ) : (
              <div className="h-16 w-24 rounded-lg bg-panel-soft shrink-0" />
            )}
            <div className="flex-1 min-w-0">
              <div className="font-semibold truncate">
                {l.address ? l.address : l.neighborhood}
              </div>
              <div className="text-xs text-panel-2 truncate">
                {l.neighborhood} · {formatBedsBaths(l.beds, l.baths)} · ${l.actual_rent.toLocaleString()}
                {viewUrl && (
                  <>
                    {" · "}
                    <a href={viewUrl} target="_blank" rel="noopener noreferrer" className="underline hover:text-pub-bg">
                      view ↗
                    </a>
                  </>
                )}
              </div>
              <div className="text-xs text-panel-2 flex gap-2 flex-wrap mt-0.5">
                <Tag>{l.source}</Tag>
                <Tag tone={l.review_status === "ready" ? "green" : "amber"}>{l.review_status}</Tag>
                <Tag>{l.status}</Tag>
                <Tag tone={l.is_off_market ? "green" : "amber"}>{l.is_off_market ? "off-market" : "on-market"}</Tag>
                <Tag>{l.listing_brokerage ?? "no brokerage"}</Tag>
                {isWildcard(l.category) && <Tag tone="green">{CATEGORY_LABEL[l.category!]}</Tag>}
                {l.permission_received && <Tag tone="green">permission</Tag>}
                {l.removed_at && <Tag tone="amber">taken down</Tag>}
                {(l.needs_attention ?? []).map((f) => (
                  <Tag key={f} tone="amber">{ATTENTION_LABEL[f] ?? f}</Tag>
                ))}
                <span>{l.photos.length} photo{l.photos.length === 1 ? "" : "s"}</span>
              </div>
            </div>
            <div className="flex flex-col gap-1.5 shrink-0 text-xs">
              <button onClick={() => startEdit(l)} className="rounded-full border border-panel-rule px-3 py-1.5 font-medium">Edit</button>
              {l.removed_at ? null : featurable ? (
                <>
                  <button onClick={() => setAsToday(l.id)} className="rounded-full bg-pub-bg text-pub-ink px-3 py-1.5 font-medium">
                    {schedule.has_today ? "Replace today" : "Set as today"}
                  </button>
                  <button onClick={() => patchListing(l.id, { review_status: "draft" })} className="rounded-full border border-panel-rule px-3 py-1.5">Unpublish</button>
                  <a href={`/api/admin/export/${l.id}`} target="_blank" rel="noopener noreferrer" className="rounded-full border border-panel-rule px-3 py-1.5 text-center">Post image</a>
                  <a href={`/api/admin/export/${l.id}?format=story`} target="_blank" rel="noopener noreferrer" className="rounded-full border border-panel-rule px-3 py-1.5 text-center">Story</a>
                </>
              ) : (
                <button onClick={() => approve(l)} className="rounded-full bg-pub-bg text-pub-ink px-3 py-1.5 font-medium">
                  Approve for game
                </button>
              )}
              {!l.removed_at && (
                <button onClick={() => takedown(l)} className="rounded-full border border-gold px-3 py-1.5">Take down</button>
              )}
              <button onClick={() => remove(l.id)} className="rounded-full border border-panel-rule px-3 py-1.5 text-panel-2">Delete</button>
            </div>
          </div>
          );
        })}
        {filtered.length > 60 && (
          <p className="text-center text-xs text-pub-muted">
            Showing 60 of {filtered.length}. Use search to narrow it down.
          </p>
        )}
      </section>

      <section className="rounded-3xl bg-pub-ink text-pub-bg p-6 flex flex-col gap-3 shadow-2xl shadow-pub-ink/15">
        <p className="eyebrow">Seed from Leasing OS (one-time)</p>
        <p className="text-sm text-panel-2">
          Run this read-only query in the Leasing OS SQL editor, download the result as CSV, and upload it here.
          Rows land as drafts with the unit number stripped; Refill now vets and queues them.
        </p>
        <pre className="rounded-xl bg-panel-soft p-3 text-xs font-mono whitespace-pre-wrap select-all">{SEED_EXPORT_SQL}</pre>
        <label className="self-start rounded-full bg-pub-bg text-pub-ink px-5 py-2 text-sm font-medium cursor-pointer">
          {seedUploading ? "Importing…" : "Upload CSV or JSON"}
          <input
            type="file"
            accept=".csv,.json,text/csv,application/json"
            hidden
            disabled={seedUploading}
            onChange={(e) => uploadSeed(e.target.files?.[0] ?? null)}
          />
        </label>
      </section>
    </main>
  );
}

const inputClass =
  "w-full rounded-xl border border-panel-rule px-3 py-2 text-sm focus:outline-none focus:border-pub-bg bg-pub-ink";

function Field({ label, required, children }: { label: string; required?: boolean; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="eyebrow">
        {label}
        {required && <span className="text-gold"> *</span>}
      </span>
      {children}
    </label>
  );
}

function Tag({ children, tone }: { children: React.ReactNode; tone?: "green" | "amber" }) {
  const cls =
    tone === "green" ? "bg-panel-soft text-pub-bg font-semibold"
    : tone === "amber" ? "border border-gold text-pub-bg"
    : "bg-panel-soft text-panel-2";
  return <span className={`rounded-full px-2 py-0.5 ${cls}`}>{children}</span>;
}
