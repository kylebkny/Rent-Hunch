import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import sharp from "sharp";

const BUCKET = "listing-photos";
const MAX_EDGE = 1600;
const MAX_PHOTOS = 8;

export function ourPhotoPrefix(): string {
  return `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/${BUCKET}/`;
}

export function isOurPhoto(url: string): boolean {
  return url.startsWith(ourPhotoPrefix());
}

/** Storage object path for one of our public photo URLs, else null. */
export function storagePath(url: string): string | null {
  const prefix = ourPhotoPrefix();
  return url.startsWith(prefix) ? decodeURIComponent(url.slice(prefix.length)) : null;
}

/**
 * Copy a listing's photos into our bucket as JPEGs no larger than 1600px on
 * the long edge. Photos already in the bucket are kept as-is; any photo that
 * can't be downloaded or decoded is DROPPED (never hot-linked). An empty
 * result means the listing has no usable photo.
 */
export async function rehostForQueue(
  admin: SupabaseClient,
  photos: string[]
): Promise<string[]> {
  const out: string[] = [];
  for (const url of photos.slice(0, MAX_PHOTOS)) {
    if (!url) continue;
    if (isOurPhoto(url)) {
      out.push(url);
      continue;
    }
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
      if (!res.ok) continue;
      const input = Buffer.from(await res.arrayBuffer());
      const jpeg = await sharp(input)
        .rotate() // respect EXIF orientation
        .resize(MAX_EDGE, MAX_EDGE, { fit: "inside", withoutEnlargement: true })
        .jpeg({ quality: 82, mozjpeg: true })
        .toBuffer();
      const path = `queue/${crypto.randomUUID()}.jpg`;
      const { error } = await admin.storage
        .from(BUCKET)
        .upload(path, jpeg, { contentType: "image/jpeg", upsert: false });
      if (error) continue;
      out.push(admin.storage.from(BUCKET).getPublicUrl(path).data.publicUrl);
    } catch {
      // Dead link or undecodable image: drop it.
    }
  }
  return out;
}

/** Delete our copies of these photos (takedowns). External URLs are ignored. */
export async function deleteOurPhotos(admin: SupabaseClient, photos: string[]): Promise<void> {
  const paths = photos.map(storagePath).filter((p): p is string => !!p);
  if (paths.length > 0) await admin.storage.from(BUCKET).remove(paths);
}
