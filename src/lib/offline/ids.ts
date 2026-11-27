/** Client-generated UUID used as the write idempotency key. */
export function newClientId(): string {
  const cryptoRef = globalThis.crypto;
  if (cryptoRef && typeof cryptoRef.randomUUID === "function") {
    return cryptoRef.randomUUID();
  }

  // Fallback for non-secure contexts where crypto.randomUUID is unavailable.
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (char) => {
    const random = Math.floor(Math.random() * 16);
    const digit = char === "x" ? random : (random & 0x3) | 0x8;
    return digit.toString(16);
  });
}
