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
    featured: true,
    games: ["perfect-pair", "couple-quiz"],
  },
  {
    id: "family",
    title: "Family Events",
    description: "Bring the whole family together.",
    featured: true,
    games: ["family-files", "family-generations", "family-mixup"],
  },
  {
    id: "staff",
    title: "Staff Parties",
    description: "Make your staff event memorable.",
    featured: true,
    games: ["work-quiz"],
  },
  {
    id: "team",
    title: "Team Building",
    description: "Connect, compete and have fun.",
    featured: true,
    games: ["team-challenge", "sports-arena"],
  },
  {
    id: "school",
    title: "Schools & Education",
    description: "Make learning exciting.",
    featured: true,
    games: ["classroom", "number-quest", "time-travellers", "around-the-world"],
  },
  {
    id: "birthday",
    title: "Birthdays",
    description: "Celebrate with a personal quiz.",
    featured: true,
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
    games: ["the-big-12", "birthday-quiz", "torah-quiz"],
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
