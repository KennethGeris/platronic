/** Guest-facing order link: table QR menu when seated, takeout otherwise. */
export function guestOrderHref(
  slug: string,
  validTableToken: string | null,
): string {
  const encodedSlug = encodeURIComponent(slug);
  return validTableToken
    ? `/r/${encodedSlug}/${encodeURIComponent(validTableToken)}`
    : `/r/${encodedSlug}/order`;
}
