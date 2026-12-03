import { NextResponse } from "next/server";
import { createClient as createAuthClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSliderBasisRent } from "@/lib/listings-pool";
import { isWildcard } from "@/lib/category";
import { computeSliderMax } from "@/lib/guess-slider";
import type { HintReveal, TodayChallengeResponse } from "@/lib/types";
import { todayET } from "@/lib/dates";
import { ensureChallengeFor } from "@/lib/rollover";
import { creditLine } from "@/lib/credit";


export async function GET() {
  const authClient = await createAuthClient();
  const {
    data: { user },
  } = await authClient.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  const admin = createAdminClient();
  const challengeDate = todayET();

  const loadChallenge = () =>
    admin
      .from("daily_challenges")
      .select(
        "id, edition, challenge_date, listings(neighborhood, city, beds, baths, sqft, amenities, transit, nearby, photos, listing_brokerage, removed_at, category)"
      )
      .eq("challenge_date", challengeDate)
      .maybeSingle();

  let { data: challenge, error: challengeError } = await loadChallenge();

  // The cron normally creates today's round just after midnight ET. If it
  // hasn't run (or failed), the first player of the day creates it from the
  // queue instead of everyone getting a 404.
  if (!challenge && !challengeError) {
    const rolled = await ensureChallengeFor(admin, challengeDate);
    if (rolled) ({ data: challenge, error: challengeError } = await loadChallenge());
  }

  if (challengeError || !challenge) {
    return NextResponse.json(
      { error: "No challenge available for today" },
      { status: 404 }
    );
  }

  const listing = Array.isArray(challenge.listings)
    ? challenge.listings[0]
    : challenge.listings;

  if (!listing) {
    return NextResponse.json(
      { error: "Challenge is missing its listing" },
      { status: 500 }
    );
  }

  const [{ data: existingGuess }, { data: state }, maxFeaturedRent] = await Promise.all([
    admin
      .from("guesses")
      .select("round, guess_amount, score")
      .eq("user_id", user.id)
      .eq("challenge_id", challenge.id)
      .maybeSingle(),
    admin
      .from("game_state")
      .select("current_round, guesses, hint")
      .eq("user_id", user.id)
      .eq("challenge_id", challenge.id)
      .maybeSingle(),
    getSliderBasisRent(admin, listing.beds, listing.category),
  ]);

  const body: TodayChallengeResponse = {
    challenge_id: challenge.id,
    edition: challenge.edition,
    challenge_date: challenge.challenge_date,
    clues: {
      neighborhood: listing.neighborhood,
      city: listing.city,
      beds: listing.beds,
      baths: listing.baths,
      sqft: listing.sqft ?? null,
      amenities: listing.amenities ?? [],
      transit: listing.transit,
      nearby: listing.nearby ?? null,
    },
    photos: !listing.removed_at && Array.isArray(listing.photos) ? (listing.photos as string[]) : [],
    slider_max: computeSliderMax(maxFeaturedRent),
    guess: existingGuess
      ? {
          round: existingGuess.round,
          guess_amount: existingGuess.guess_amount,
          score: existingGuess.score,
        }
      : null,
    game_state: state
      ? {
          current_round: state.current_round,
          guesses: Array.isArray(state.guesses) ? state.guesses : [],
        }
      : null,
    hint: (state?.hint as HintReveal | null) ?? null,
    credit: creditLine(listing.listing_brokerage),
    photos_removed: !!listing.removed_at,
    wildcard: isWildcard(listing.category),
  };

  return NextResponse.json(body);
}
