/**
 * Create a URL-safe slug from a restaurant name.
 * Falls back to "restaurant" when the input has no usable characters.
 */
export function slugify(input: string): string {
  const slug = input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);

  return slug || "restaurant";
}

/** Append a short random suffix to a slug to avoid collisions. */
export function withSlugSuffix(slug: string, suffix: string): string {
  const cleanSuffix = suffix.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 6);
  return `${slug}-${cleanSuffix}`.slice(0, 56);
}
