import { readPublicPreviewSource } from "@qa-source/server/api/public-preview-source"

process.env.TADAZZ_PUBLIC_GAME_PREVIEW_ENABLED = "true"
const ids = ["great-guessoff", "family-mixup", "royal-quiz", "neon-arcade", "retro-tv", "magic-storybook", "sports-arena", "mystery-noir"]
console.log(JSON.stringify(Object.fromEntries(ids.map(id => {
  const value = readPublicPreviewSource(id)
  if (!value) throw new Error("No source-controlled public projection: " + id)
  return [id, value]
}))))
