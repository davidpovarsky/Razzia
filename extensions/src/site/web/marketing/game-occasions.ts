interface GameOccasion {
  id: string
  title: string
  featured?: boolean
  description?: string
  games: readonly string[]
  templates?: readonly string[]
}

export const gameOccasions: readonly GameOccasion[] = [
  {
    id: "sheva-brachos",
    title: "Sheva Brachos",
    description: "Celebrate the happy couple.",
    games: ["perfect-pair"],
  },
  {
    id: "family",
    title: "Family Events",
    featured: true,
    description: "Bring the whole family together.",
    games: ["family-mixup", "great-guessoff", "story"],
  },
  {
    id: "staff",
    title: "Staff Parties",
    featured: true,
    description: "Make your staff event memorable.",
    games: ["office-plot-twist"],
    templates: ["staff-party"],
  },
  {
    id: "school",
    title: "Schools & Education",
    featured: true,
    description: "Make learning exciting.",
    games: ["classroom", "number-quest", "time-travellers", "around-the-world"],
  },
  {
    id: "birthday",
    title: "Birthdays",
    description: "Celebrate with a personal quiz.",
    games: ["birthday-spotlight"],
  },
  { id: "anniversary", title: "Anniversaries", games: ["through-the-years"] },
  {
    id: "family-reunion",
    title: "Family Reunions",
    games: ["family-mixup", "through-the-years"],
  },
  { id: "bas-mitzvah", title: "Bas Mitzvah", games: ["the-big-12"] },
  {
    id: "general",
    title: "General Knowledge",
    games: ["great-guessoff", "family-mixup", "royal-quiz", "mystery-noir"],
  },
  {
    id: "storytelling",
    title: "Storytelling",
    games: ["story", "office-plot-twist"],
  },
  { id: "maths", title: "Maths", games: ["number-quest"] },
  { id: "history", title: "History", games: ["time-travellers"] },
  { id: "geography", title: "Geography", games: ["around-the-world"] },
]

export function getOccasion(id: string | null | undefined) {
  return gameOccasions.find((occasion) => occasion.id === id)
}

export function matchesOccasion(gameId: string, occasionId: string) {
  return getOccasion(occasionId)?.games.includes(gameId) ?? false
}

export function occasionHref(id?: string) {
  return id ? `/?view=store&occasion=${encodeURIComponent(id)}` : "/?view=store"
}
