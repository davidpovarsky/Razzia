import type { OriginalThemeId } from "../../core/show-themes/original-theme-families"

/** Only the winning card receives this accent. The shared owner sets duration,
 * phase, stacking, pause and cleanup. Every profile returns to baseline. */
const profiles: Record<OriginalThemeId | "classic", Keyframe[]> = {
  // The original archive marks the correct paper by its mint border and stamp.
  // It does not lift the whole row; the native reveal owner still times this cue.
  "school-files": [
    { transform: "none", filter: "none" },
    { transform: "none", filter: "none" },
  ],
  "family-mixup": [
    { transform: "none", filter: "none" },
    {
      transform: "translateY(-12px) scale(1.14)",
      filter: "brightness(1.12)",
      offset: 0.22,
    },
    {
      transform: "translateY(-12px) scale(1.14)",
      filter: "brightness(1.12)",
      offset: 0.76,
    },
    { transform: "none", filter: "none" },
  ],
  "royal-quiz": [
    { filter: "none" },
    { filter: "brightness(1.25) drop-shadow(0 0 28px #efce87)", offset: 0.4 },
    { filter: "brightness(1.16) drop-shadow(0 0 18px #fff4d8)", offset: 0.78 },
    { filter: "none" },
  ],
  "neon-arcade": [
    { filter: "none" },
    { filter: "drop-shadow(0 0 24px #62f3e6) brightness(1.2)", offset: 0.22 },
    { filter: "drop-shadow(0 0 12px #ed7cff)", offset: 0.48 },
    { filter: "drop-shadow(0 0 26px #62f3e6) brightness(1.14)", offset: 0.74 },
    { filter: "none" },
  ],
  "retro-tv": [
    { transform: "none", filter: "none" },
    {
      transform: "perspective(1100px) rotateX(-9deg) scale(1.025)",
      filter: "brightness(1.17)",
      offset: 0.35,
    },
    {
      transform: "perspective(1100px) rotateX(4deg)",
      filter: "brightness(1.08)",
      offset: 0.68,
    },
    { transform: "none", filter: "none" },
  ],
  "magic-storybook": [
    { filter: "none", transform: "none" },
    {
      filter: "drop-shadow(0 0 22px #fff1c9)",
      transform: "perspective(1200px) rotateY(-5deg)",
      offset: 0.3,
    },
    {
      filter: "drop-shadow(0 0 18px #f5d992)",
      transform: "perspective(1200px) rotateY(3deg)",
      offset: 0.72,
    },
    { filter: "none", transform: "none" },
  ],
  "crystal-future": [
    { filter: "none" },
    {
      filter:
        "brightness(1.32) saturate(1.4) drop-shadow(0 -12px 24px #b4f6ff)",
      offset: 0.32,
    },
    {
      filter: "brightness(1.18) drop-shadow(0 12px 18px #a4bcff)",
      offset: 0.72,
    },
    { filter: "none" },
  ],
  "carnival-pop": [
    { transform: "none", filter: "none" },
    {
      transform: "scale(1.07) rotate(-2deg)",
      filter: "drop-shadow(0 0 12px #ff93bf)",
      offset: 0.25,
    },
    {
      transform: "scale(1.04) rotate(2deg)",
      filter: "drop-shadow(0 0 18px #ffe179)",
      offset: 0.55,
    },
    { transform: "none", filter: "none" },
  ],
  "sports-arena": [
    { transform: "none", filter: "none" },
    {
      transform: "translateX(8px) skewX(-2deg)",
      filter: "brightness(1.25) drop-shadow(-12px 0 12px #8cbcff)",
      offset: 0.25,
    },
    { transform: "translateX(0)", filter: "brightness(1.15)", offset: 0.75 },
    { transform: "none", filter: "none" },
  ],
  "mystery-noir": [
    { filter: "none" },
    {
      filter: "brightness(1.32) contrast(1.08) drop-shadow(0 0 34px #d4af7b)",
      offset: 0.5,
    },
    { filter: "brightness(1.12) drop-shadow(0 0 12px #e9ddc7)", offset: 0.83 },
    { filter: "none" },
  ],
  classic: [
    { transform: "none", filter: "none" },
    {
      transform: "scale(1.04)",
      filter: "brightness(1.25) drop-shadow(0 0 16px #eaff59)",
      offset: 0.3,
    },
    { transform: "scale(1.04)", filter: "brightness(1.1)", offset: 0.73 },
    { transform: "none", filter: "none" },
  ],
}

export function correctRevealFrames(family?: OriginalThemeId): Keyframe[] {
  return profiles[family ?? "classic"].map((frame) => ({ ...frame }))
}
