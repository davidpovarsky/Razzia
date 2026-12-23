/**
 * SHA-256 of pictures that carry a private client's logos or event title. The
 * approval of 19 December 2026 covers reuse of the Office design, not these
 * marks, so no new public package or public web file may contain them.
 */
const WITHHELD_PUBLIC_MEDIA = new Set([
  // Office Plot Twist 1.0.0 to 1.0.2: closed, last-frame, palette-trophy.
  "4cf74a3ef267585cb24f584e39a038bd72aaca84c871e7f242c2ac989eaf42e6",
  "ebb81804e90966237f7576765d22df912087b98098e86867d5de19d4ef7f48e3",
  "507b532afd547ca13d8ebefc58d249d6d8feb0c65948676e7c24db07447f990d",
])

export const isWithheldPublicMedia = (sha256: string) =>
  WITHHELD_PUBLIC_MEDIA.has(sha256)
