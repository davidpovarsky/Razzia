interface GameOccasion {
  id: string
  title: string
  featured?: boolean
  description?: string
  games: readonly string[]
}

export const gameOccasions: readonly GameOccasion[] = [
  {
    id: "sheva-brachos",
    title: "Sheva Brachos",
    description: "Celebrate the happy couple.",
    games: ["perfect-pair", "couple-quiz"],
  },
  {
    id: "family",
    title: "Family Events",
    featured: true,
    description: "Bring the whole family together.",
    games: ["family-files", "family-generations", "family-mixup"],
  },
  {
    id: "staff",
    title: "Staff Parties",
    featured: true,
    description: "Make your staff event memorable.",
    games: ["work-quiz"],
  },
  {
    id: "team",
    title: "Team Building",
    description: "Connect, compete and have fun.",
    games: ["team-challenge", "sports-arena"],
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
    games: ["birthday-spotlight", "birthday-quiz"],
  },
  {
    id: "anniversary",
    title: "Anniversaries",
    games: ["through-the-years", "couple-quiz", "family-generations"],
  },
  {
    id: "family-reunion",
    title: "Family Reunions",
    games: ["family-generations", "family-mixup"],
  },
  {
    id: "bar-bat-mitzvah",
    title: "Bar/Bat Mitzvah",
    games: ["birthday-quiz", "torah-quiz"],
  },
  {
    id: "bas-mitzvah",
    title: "Bas Mitzvah",
    games: ["the-big-12"],
  },
  {
    id: "jewish-holidays",
    title: "Jewish Holidays",
    games: ["torah-quiz", "family-files"],
  },
  {
    id: "children",
    title: "Children’s Parties",
    games: ["birthday-quiz", "story", "magic-storybook"],
  },
  {
    id: "general",
    title: "General Knowledge",
    games: ["great-guessoff", "royal-quiz", "neon-arcade", "mystery-noir"],
  },
  { id: "storytelling", title: "Storytelling", games: ["story"] },
  { id: "maths", title: "Maths", games: ["number-quest"] },
  { id: "history", title: "History", games: ["time-travellers"] },
  { id: "geography", title: "Geography", games: ["around-the-world"] },
  { id: "torah", title: "Torah Knowledge", games: ["torah-quiz"] },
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
