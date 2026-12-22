import {
  AROUND_THE_WORLD_THEME_VERSION,
  AROUND_THE_WORLD_WINNER_TITLE,
} from "../show-themes/around-the-world"
import { celebrationAudienceContent } from "../celebration-placeholders"
import { throughTheYearsSceneCopy } from "../show-themes/through-the-years"
import { staffAudienceText } from "../staff-placeholders"
import officeSource from "../../../game-templates/office-plot-twist/show.json" with { type: "json" }
import story from "./story.json" with { type: "json" }
import staffSource from "../../../game-templates/staff-party/staff-party.tada.json" with { type: "json" }
import {
  RESULT_PERCENTAGE_MS,
  RESULT_CORRECT_EMPHASIS_MS,
} from "../result-reveal-timing"
import { tadaShowV1Schema, type TadaShowV1 } from "../show-authoring-schema"
import { GREAT_GUESS_OFF_COVER_URL } from "../game-poster"
import {
  numberQuestCoverArt,
  numberQuestTemplateThemeVersion,
} from "../show-themes/number-quest-cover-art"
import { makeNumberQuestCards } from "./number-quest"
import { celebrationCover } from "../show-themes/celebration-cover-art"
import { quiz, poll, type Round } from "./public-demo-authoring"
import { occasionExamples, occasionRounds } from "./occasion-games"
import {
  celebrationGame,
  celebrationGames,
  celebrationShow,
} from "./celebration-games"
import {
  familyMixupRounds,
  familyMixupDemoDefinition,
  makeFamilyMixupCards,
} from "./family-mixup"
import {
  originalThemeDemoDefinitions,
  originalThemeRounds,
  makeOriginalThemeCards,
} from "./original-theme-demos"
import { isOriginalThemeId } from "../show-themes/original-theme-families"
import {
  currentOriginalThemeVersion,
  isApprovedThemeId,
  APPROVED_THEME_VERSION,
} from "../show-themes/approved-theme-versions"

/** Original, public examples. This catalogue never reads a customer's account. */
export interface PublicDemoMetadata {
  id: string
  title: string
  category: "Trivia" | "Survey" | "Story"
  time: string
  desc: string
  subtitle?: string
  audience: readonly string[]
  themeId: string
  themeName: string
  accent: string
  gradient: string
  visual: string
  questionCount: number
  coverUrl: string
}

export interface PublicDemo {
  metadata: PublicDemoMetadata
  show: ReturnType<typeof celebrationShow>
}

const rounds: Record<string, Round[]> = {
  ...originalThemeRounds,
  ...occasionRounds,
  "family-mixup": familyMixupRounds,
  "great-guessoff": [
    poll(
      "family-fun",
      "What causes the biggest delay when the whole family is going out?",
      {
        answers: [
          "Getting everyone ready",
          "Finding missing things",
          "Last-minute changes",
          "Actually getting out the door",
        ],
      },
    ),
    quiz("picture-trivia", "Which of these is actually a berry?", {
      answers: ["Banana", "Strawberry", "Raspberry", "Cherry"],
      correct: 1,
      pictures: ["banana", "strawberry", "raspberry", "cherry"].map(
        (name) => `/tadazz-show/great-guessoff/${name}.webp`,
      ),
    }),
    poll(
      "at-work",
      "What's the real reason a five-minute meeting turns into half an hour?",
      {
        answers: [
          "Just one more thing…",
          "Technical problems",
          "Off-topic conversations",
          "Someone arriving late",
        ],
      },
    ),
    quiz("quick-trivia", "How many hearts does an octopus have?", {
      answers: ["One", "Two", "Three", "Four"],
      correct: 3,
    }),
    poll("party-personality", "Which one are YOU at a party?", {
      answers: [
        "The Organiser",
        "The Entertainer",
        "The Photographer",
        "The Snack Hunter",
      ],
      pictures: [
        "organiser",
        "entertainer",
        "photographer",
        "snack-hunter",
      ].map((name) => `/tadazz-show/great-guessoff/${name}.webp`),
    }),
  ],
  crowd: [
    poll("perfect-evening", "You have a completely free evening. What wins?", {
      answers: [
        "A great film",
        "Dinner with friends",
        "A new adventure",
        "Peace and quiet",
      ],
    }),
    poll("secret-superpower", "Which everyday superpower would you choose?", {
      answers: [
        "Never lose your keys",
        "Always find a parking space",
        "Finish the washing instantly",
        "Remember every name",
      ],
    }),
    poll("weekend-plan", "The group has one day together. What should we do?", {
      answers: [
        "Explore somewhere new",
        "Cook a huge meal",
        "Play games all afternoon",
        "Walk and talk",
      ],
    }),
    poll("group-chat", "What is your group-chat personality?", {
      answers: [
        "The planner",
        "The joke supplier",
        "The quick responder",
        "The quiet reader",
      ],
    }),
    poll("small-delight", "Which tiny thing improves your day the most?", {
      answers: [
        "A favourite song",
        "A message from a friend",
        "A delicious snack",
        "Finishing a tricky task",
      ],
    }),
    poll("time-travel", "Which moment would you most like to visit?", {
      answers: [
        "A favourite childhood day",
        "A spectacular future city",
        "An amazing concert",
        "A family celebration",
      ],
    }),
    poll("choose-challenge", "Which challenge would this room enjoy most?", {
      answers: [
        "A team puzzle",
        "A creative invention",
        "A quick-fire quiz",
        "A storytelling challenge",
      ],
    }),
    poll("one-more-round", "We have time for one more thing. You choose!", {
      answers: [
        "One last quiz round",
        "A photo together",
        "A heartfelt thank-you",
        "A victory dance",
      ],
    }),
  ],
  quiz: [
    quiz(
      "wordplay",
      "Which word is a palindrome: the same forwards and backwards?",
      { answers: ["Planet", "Level", "Window", "Silver"], correct: 2 },
    ),
    quiz("number-pattern", "Complete the pattern: 3, 6, 12, 24, …", {
      answers: ["30", "36", "48", "60"],
      correct: 3,
    }),
    quiz("music", "How many strings does a standard violin have?", {
      answers: ["Three", "Four", "Five", "Six"],
      correct: 2,
    }),
    quiz("world", "Which ocean lies between the Americas and Europe?", {
      answers: ["Pacific", "Indian", "Atlantic", "Arctic"],
      correct: 3,
    }),
    quiz("mental-maths", "What is 25% of 240?", {
      answers: ["40", "50", "60", "80"],
      correct: 3,
    }),
    quiz(
      "art",
      "Which pair are complementary colours on a traditional painter's colour wheel?",
      {
        answers: [
          "Red and orange",
          "Blue and green",
          "Yellow and orange",
          "Blue and orange",
        ],
        correct: 4,
      },
    ),
    quiz(
      "calendar-logic",
      "If yesterday was Monday, what day is the day after tomorrow?",
      { answers: ["Wednesday", "Thursday", "Friday", "Saturday"], correct: 2 },
    ),
    quiz("final-code", "AZ, BY, CX, DW… What comes next?", {
      answers: ["EU", "EV", "FU", "EX"],
      correct: 2,
    }),
  ],
  story: story.rounds.flatMap((round) =>
    round.questions.map((q) => ({
      ...poll(q.id, q.prompt, { answers: q.options.map((a) => a.label) }),
      timeSeconds: q.seconds,
      answers: q.options.map((a) => ({
        text: a.label,
        display: "both" as const,
        imageUrl: "/tadazz-show/story-20261219/" + a.image,
        alt: a.alt,
      })),
    })),
  ),
  picture: [
    quiz("three-sides", "Which picture has exactly three sides?", {
      answers: ["Triangle", "Circle", "Square", "Star"],
      correct: 1,
      pictures: ["triangle", "circle", "square", "star"],
    }),
    quiz(
      "rainy-day",
      "Which picture shows something you would use in the rain?",
      {
        answers: ["Sun", "Umbrella", "Balloon", "Leaf"],
        correct: 2,
        pictures: ["sun", "umbrella", "balloon", "leaf"],
      },
    ),
    quiz(
      "space-trip",
      "Which picture shows a vehicle designed to travel into space?",
      {
        answers: ["Sailboat", "Bicycle", "Rocket", "Train"],
        correct: 3,
        pictures: ["boat", "bicycle", "rocket", "train"],
      },
    ),
    quiz("plant-part", "Which picture is part of a plant?", {
      answers: ["Star", "Balloon", "Cloud", "Leaf"],
      correct: 4,
      pictures: ["star", "balloon", "cloud", "leaf"],
    }),
    quiz("wheels", "Which vehicle usually has two wheels?", {
      answers: ["Train", "Bicycle", "Sailboat", "Rocket"],
      correct: 2,
      pictures: ["train", "bicycle", "boat", "rocket"],
    }),
    quiz("round-shape", "Which shape has no corners?", {
      answers: ["Square", "Star", "Circle", "Triangle"],
      correct: 3,
      pictures: ["square", "star", "circle", "triangle"],
    }),
    quiz("weather", "Which picture can bring rain?", {
      answers: ["Cloud", "Bicycle", "Star", "Balloon"],
      correct: 1,
      pictures: ["cloud", "bicycle", "star", "balloon"],
    }),
    quiz("sailing", "Which vehicle moves using a sail and the wind?", {
      answers: ["Rocket", "Train", "Bicycle", "Sailboat"],
      correct: 4,
      pictures: ["rocket", "train", "bicycle", "boat"],
    }),
  ],
  truth: [
    quiz("square", "Every square is also a rectangle. Fact or fiction?", {
      answers: ["Fact", "Fiction"],
      correct: 1,
    }),
    quiz(
      "kilogram",
      "One kilogram equals one hundred grams. Fact or fiction?",
      { answers: ["Fact", "Fiction"], correct: 2 },
    ),
    quiz("sun", "The Sun is a star. Fact or fiction?", {
      answers: ["Fact", "Fiction"],
      correct: 1,
    }),
    quiz(
      "sound",
      "Sound can travel through a complete vacuum. Fact or fiction?",
      { answers: ["Fact", "Fiction"], correct: 2 },
    ),
    quiz("ice", "Ice is water in its solid state. Fact or fiction?", {
      answers: ["Fact", "Fiction"],
      correct: 1,
    }),
    quiz("octagon", "An octagon has six sides. Fact or fiction?", {
      answers: ["Fact", "Fiction"],
      correct: 2,
    }),
    quiz(
      "orbit",
      "Earth takes roughly one year to orbit the Sun. Fact or fiction?",
      { answers: ["Fact", "Fiction"], correct: 1 },
    ),
    quiz("negative", "Minus five is greater than minus two. Fact or fiction?", {
      answers: ["Fact", "Fiction"],
      correct: 2,
    }),
  ],
  finale: [
    quiz("opening-code", "The final starts now: what is 7 × 8?", {
      answers: ["48", "54", "56", "64"],
      correct: 3,
    }),
    quiz(
      "double",
      "A team has 18 points and doubles its score. How many points now?",
      { answers: ["20", "28", "36", "38"], correct: 3 },
    ),
    quiz("word", "Which word can follow both 'rain' and 'cross'?", {
      answers: ["Light", "Bow", "Shine", "Coat"],
      correct: 2,
    }),
    quiz("shape", "Which regular shape has five sides?", {
      answers: ["Triangle", "Pentagon", "Hexagon", "Octagon"],
      correct: 2,
    }),
    quiz("letters", "Which letter appears exactly twice in TEAMWORK?", {
      answers: ["T", "E", "M", "None of them"],
      correct: 4,
    }),
    quiz("sequence", "Find the missing number: 1, 4, 9, 16, …", {
      answers: ["20", "24", "25", "32"],
      correct: 3,
    }),
    quiz("finish", "Which is the same as three quarters?", {
      answers: ["25%", "50%", "60%", "75%"],
      correct: 4,
    }),
    quiz(
      "champion",
      "Final answer: what is the sum of the numbers from 1 to 5?",
      { answers: ["10", "12", "15", "20"], correct: 3 },
    ),
  ],
  family: [
    poll("family-day", "The whole family has a free day. What is the plan?", {
      answers: [
        "A picnic adventure",
        "A baking challenge",
        "A games marathon",
        "A trip somewhere new",
      ],
    }),
    quiz("riddle", "I have hands but cannot clap. What am I?", {
      answers: ["A clock", "A chair", "A cloud", "A book"],
      correct: 1,
    }),
    poll("superpower", "Which family superpower would be most useful?", {
      answers: [
        "Finding everything instantly",
        "Making dinner appear",
        "Tidying with a click",
        "Being on time together",
      ],
    }),
    quiz(
      "shared-snack",
      "Four people share 12 biscuits equally. How many does each person get?",
      { answers: ["Two", "Three", "Four", "Six"], correct: 2 },
    ),
    poll("family-role", "Which role would you take on a family adventure?", {
      answers: [
        "Map reader",
        "Snack keeper",
        "Photographer",
        "Chief entertainer",
      ],
    }),
    quiz(
      "rainbow",
      "Which of these is not traditionally named as a rainbow colour?",
      { answers: ["Red", "Green", "Brown", "Violet"], correct: 3 },
    ),
    poll("happy-memory", "What makes the best family memory?", {
      answers: [
        "A shared laugh",
        "Trying something new",
        "A lovely meal",
        "Helping each other",
      ],
    }),
    quiz("riddle-finale", "What gets wetter as it dries you?", {
      answers: ["A sponge", "A towel", "An umbrella", "A raincoat"],
      correct: 2,
    }),
  ],
  classroom: [
    quiz("maths", "What is 8 × 6?", {
      answers: ["42", "46", "48", "56"],
      correct: 3,
    }),
    quiz("language", "Which word is an adjective?", {
      answers: ["Jump", "Quickly", "Bright", "Pencil"],
      correct: 3,
    }),
    quiz("science", "What do plants absorb through their roots?", {
      answers: ["Sunlight", "Water", "Clouds", "Moonlight"],
      correct: 2,
    }),
    quiz("geometry", "How many degrees are there in a right angle?", {
      answers: ["45", "90", "180", "360"],
      correct: 2,
    }),
    quiz("fractions", "Which fraction is equal to one half?", {
      answers: ["2/4", "1/4", "3/4", "4/4"],
      correct: 1,
    }),
    quiz("science-sky", "Which object orbits Earth?", {
      answers: ["The Sun", "Mars", "The Moon", "Venus"],
      correct: 3,
    }),
    quiz("time", "How many minutes are there in an hour and a half?", {
      answers: ["60", "75", "90", "120"],
      correct: 3,
    }),
    poll("reflection", "Which discovery would you like to explore next?", {
      answers: [
        "Space and planets",
        "Animals and nature",
        "Numbers and puzzles",
        "Stories and imagination",
      ],
    }),
  ],
  team: [
    poll("team-strength", "Which strength would you bring to a new project?", {
      answers: [
        "Clear planning",
        "Fresh ideas",
        "Careful attention",
        "Keeping everyone connected",
      ],
    }),
    quiz(
      "project-maths",
      "A project has 20 tasks and 15 are complete. What percentage is finished?",
      { answers: ["25%", "50%", "75%", "90%"], correct: 3 },
    ),
    poll("kick-off", "What helps you most when a team starts something new?", {
      answers: [
        "A clear shared goal",
        "Time to ask questions",
        "Knowing everyone's role",
        "Seeing an example",
      ],
    }),
    quiz("puzzle", "Which comes next: 2, 5, 8, 11, …?", {
      answers: ["12", "13", "14", "15"],
      correct: 3,
    }),
    poll(
      "celebrate",
      "How would you most like the team to celebrate a success?",
      {
        answers: [
          "A shared lunch",
          "Personal thank-you notes",
          "A fun team challenge",
          "Time to reflect together",
        ],
      },
    ),
    quiz(
      "time-zone-free",
      "A meeting starts at 10:15 and lasts 45 minutes. When does it finish?",
      { answers: ["10:45", "11:00", "11:15", "11:30"], correct: 2 },
    ),
    poll("next-step", "What would make our next collaboration even better?", {
      answers: [
        "Clearer priorities",
        "More space for ideas",
        "Faster feedback",
        "More shared learning",
      ],
    }),
    poll("team-word", "Choose one word for the team we want to be.", {
      answers: ["Curious", "Supportive", "Resourceful", "Bold"],
    }),
  ],
}

type Definition = Omit<PublicDemoMetadata, "coverUrl" | "questionCount">
const definitions: Definition[] = [
  {
    id: "great-guessoff",
    title: "The Great Guess-off",
    category: "Trivia",
    time: "5–8 min",
    desc: "Five playful survey and trivia rounds, picture choices, a leaderboard and a grand winner reveal. Free interactive sample.",
    audience: ["Families", "Adults", "Organisations"],
    themeId: "tadazz-classic",
    themeName: "Tadazz Classic",
    accent: "#e5ff37",
    gradient: "linear-gradient(125deg,#20044e,#6834b7 50%,#d536b6)",
    visual: "z",
  },
  {
    id: "crowd",
    title: "The Crowd Decides",
    category: "Survey",
    time: "8–15 min",
    desc: "Eight lively conversation starters. Compare choices, discover surprising connections and let your real audience decide.",
    audience: ["Adults", "Organisations"],
    themeId: "tadazz-electric-social",
    themeName: "Electric Social",
    accent: "#57e9ff",
    gradient: "linear-gradient(135deg,#18133c,#702d9a 56%,#dc658c)",
    visual: "orb",
  },
  {
    id: "quiz",
    title: "The Big Quiz",
    category: "Trivia",
    time: "10–20 min",
    desc: "A sophisticated quiz night of wordplay, music, numbers and general knowledge, with a gold-lit final scoreboard.",
    audience: ["Adults", "Organisations"],
    themeId: "tadazz-midnight-club",
    themeName: "Midnight Club",
    accent: "#e8be69",
    gradient: "linear-gradient(135deg,#071827,#143a58 60%,#81603f)",
    visual: "z",
  },
  {
    id: "story",
    title: "Story Builder",
    category: "Story",
    time: "10–20 min",
    desc: story.description,
    subtitle: story.subtitle,
    audience: ["Children", "Families", "Schools"],
    themeId: "story-builder",
    themeName: "Story Builder",
    accent: "#f4c983",
    gradient: "linear-gradient(135deg,#12372b,#3a6553 60%,#a4825a)",
    visual: "rings",
  },
  {
    id: "picture",
    title: "Picture Perfect",
    category: "Trivia",
    time: "8–15 min",
    desc: "Bright original illustrations turn shapes, weather and everyday discoveries into eight accessible picture rounds.",
    audience: ["Children", "Families", "Schools"],
    themeId: "tadazz-colour-pop",
    themeName: "Colour Pop",
    accent: "#ffaf8d",
    gradient: "linear-gradient(135deg,#132563,#3d4ba6 55%,#ba607a)",
    visual: "cards",
  },
  {
    id: "truth",
    title: "Fact or Fiction",
    category: "Trivia",
    time: "8–15 min",
    desc: "Eight clear fact-or-fiction challenges across science, shapes and numbers. Commit to an answer, then discover the truth.",
    audience: ["Schools", "Families"],
    themeId: "tadazz-curiosity-lab",
    themeName: "Curiosity Lab",
    accent: "#c5ef88",
    gradient: "linear-gradient(135deg,#093b3e,#17645d 60%,#58773d)",
    visual: "glyph",
  },
  {
    id: "finale",
    title: "The Grand Finale",
    category: "Trivia",
    time: "8–15 min",
    desc: "A celebratory final showdown: eight quick challenges, a polished gold stage and a winner moment worth sharing.",
    audience: ["Adults", "Organisations", "Families"],
    themeId: "tadazz-golden-hour",
    themeName: "Golden Hour",
    accent: "#f5c96b",
    gradient: "linear-gradient(135deg,#2c1738,#65404e 55%,#a87b45)",
    visual: "z",
  },
  {
    id: "family",
    title: "Family Fiesta",
    category: "Survey",
    time: "10–20 min",
    desc: "Warm conversation, easy riddles and cheerful quiz rounds for a family evening where every generation can join in.",
    audience: ["Families", "Children"],
    themeId: "tadazz-family-fiesta",
    themeName: "Family Fiesta",
    accent: "#ffbf91",
    gradient: "linear-gradient(135deg,#3d2435,#774957 55%,#b8755c)",
    visual: "rings",
  },
  {
    id: "classroom",
    title: "School Files",
    category: "Trivia",
    time: "10–20 min",
    desc: "An interactive classroom quiz covering maths, English and science.",
    audience: ["Schools", "Children"],
    themeId: "school-files",
    themeName: "School Files",
    accent: "#c8b3f1",
    gradient: "linear-gradient(135deg,#1d1730,#583e81 60%,#fb917e)",
    visual: "glyph",
  },
  {
    id: "team",
    title: "Team Together",
    category: "Survey",
    time: "10–20 min",
    desc: "Bring colleagues together with thoughtful icebreakers, light team puzzles and useful reflection on how you work best.",
    audience: ["Organisations", "Adults"],
    themeId: "tadazz-team-together",
    themeName: "Team Together",
    accent: "#ffad98",
    gradient: "linear-gradient(135deg,#102e35,#27616a 60%,#7b7471)",
    visual: "orb",
  },
  ...celebrationGames.map((game): Definition => ({
    id: game.id,
    title: game.title,
    desc: game.description,
    themeId: game.id,
    themeName: game.title,
    visual: game.id,
    accent: game.theme.accent,
    category: "Trivia",
    time: "25–35 min",
    audience: ["Families", "Adults"],
    gradient: `linear-gradient(135deg,${game.theme.background},${game.theme.mid})`,
  })),
  ...occasionExamples.map(
    ([
      id,
      title,
      desc,
      themeId,
      themeName,
      visual,
      accent,
      background,
    ]): Definition => ({
      id,
      title,
      desc,
      themeId,
      themeName,
      visual,
      accent,
      category: occasionRounds[id].every((card) => card.kind === "survey")
        ? "Survey"
        : "Trivia",
      time: "8–15 min",
      audience: ["Families", "Schools", "Organisations"],
      gradient: `linear-gradient(135deg,${background},${accent})`,
    }),
  ),
  familyMixupDemoDefinition,
  {
    id: "office-plot-twist",
    title: officeSource.title,
    themeId: "office-plot-twist-atelier",
    themeName: "The Office Plot Twist",
    category: "Story",
    desc: officeSource.note,
    time: "12–18 min",
    audience: ["Adults", "Organisations"],
    visual: "office-plot-twist",
    accent: "#ab1456",
    gradient: "#492d43",
  },
  ...originalThemeDemoDefinitions,
]

// Historical authored samples are retained for theme previews and regression fixtures.
export const authoredDemoCatalogue: readonly PublicDemoMetadata[] =
  Object.freeze(
    definitions.map((item) => {
      const illustration = occasionExamples.find(([id]) => id === item.id)?.[5]
      let coverUrl = `/tadazz-show/gallery/${illustration ?? item.id}-backdrop.png`

      const celebrationArtwork = celebrationCover(item.id)

      if (item.id === "office-plot-twist") {
        coverUrl = officeSource.posterUrl
      } else if (item.id === "around-the-world") {
        coverUrl = "/tadazz-show/gallery/around-the-world-original.png"
      } else if (item.id === "time-travellers") {
        coverUrl = "/tadazz-show/gallery/time-travellers-original.webp"
      } else if (item.id === numberQuestCoverArt.id) {
        coverUrl = numberQuestCoverArt.url
      } else if (celebrationArtwork) {
        coverUrl = celebrationArtwork.url
      } else if (item.id === "story") {
        coverUrl = "/tadazz-show/story-20261219/cover.jpg"
      } else if (item.themeId === "family-mixup") {
        coverUrl = "/tadazz-show/family-mixup/poster-jewish-20261203.webp"
      } else if (item.themeId === "school-files") {
        coverUrl = "/tadazz-show/school-files/poster.png"
      } else if (isApprovedThemeId(item.themeId)) {
        coverUrl = `/tadazz-show/originals/${item.themeId}/${APPROVED_THEME_VERSION}/poster.webp`
      } else if (isOriginalThemeId(item.themeId)) {
        coverUrl = `/tadazz-show/originals/${item.themeId}/poster.png`
      } else if (item.id === "the-big-12") {
        coverUrl = "/tadazz-show/gallery/the-big-12-poster.webp"
      } else if (item.id === "great-guessoff") {
        coverUrl = GREAT_GUESS_OFF_COVER_URL
      }

      return Object.freeze({
        ...item,
        audience: Object.freeze([...item.audience]),
        questionCount:
          item.id === "office-plot-twist"
            ? officeSource.cards.filter((card) => card.kind === "survey").length
            : (celebrationGame(item.id)?.questions.length ??
              rounds[item.id].length),
        coverUrl,
      })
    }),
  )

// Owner-curated publication list. A theme existing in the renderer is not
// permission to publish its old sample quiz. Pending event designs stay out
// until their actual authored game is complete and approved.
export const publishedGameIds = [
  "great-guessoff",
  "story",
  "family-mixup",
  "perfect-pair",
  "birthday-spotlight",
  "through-the-years",
  "the-big-12",
  "classroom",
  "number-quest",
  "time-travellers",
  "around-the-world",
  "royal-quiz",
  "mystery-noir",
  "office-plot-twist",
] as const

export const publicDemoCatalogue: readonly PublicDemoMetadata[] = Object.freeze(
  publishedGameIds.flatMap((id) =>
    authoredDemoCatalogue.filter((game) => game.id === id),
  ),
)

// Keep customisable templates separate from ready-to-host samples.
const staffQuestions = staffSource.cards.filter(
  (c) => c.kind === "quiz" || c.kind === "survey",
)
const staffDurationMs =
  staffSource.cards.reduce(
    (sum, c) => sum + (c.durationMs ?? 0) + (c.timeSeconds ?? 0) * 1000,
    0,
  ) +
  staffQuestions.length * RESULT_PERCENTAGE_MS +
  staffQuestions.filter((c) => c.kind === "quiz").length *
    RESULT_CORRECT_EMPHASIS_MS

export const staffGame: PublicDemoMetadata = Object.freeze({
  id: "staff-party",
  themeId: "staff-party",
  themeName: "Out of Office!",
  title: "Staff Party — Out of Office!",
  category: "Survey",
  time: `${Math.ceil(staffDurationMs / 60000)} min`,
  desc: "A fun school staff quiz with staffroom humour and school memories.",
  audience: ["Adults", "Schools", "Organisations"],
  accent: "#ef4935",
  gradient: "#20282d",
  visual: "staff-party",
  questionCount: staffQuestions.length,
  coverUrl: "/tadazz-show/templates/staff-party/1.0.0/cover-aa2c6b6b.webp",
})

export const editableCatalogue = Object.freeze([
  ...publicDemoCatalogue,
  staffGame,
])

function storyBuilderCards(
  questions: Round[],
  title: string,
): TadaShowV1["cards"] {
  function storySceneCopy(
    preset: string,
    round: number,
    current: string | number,
  ) {
    const part = story.rounds[round - 1]
    switch (preset) {
      case "grand-opening":
        return { title, subtitle: "Let the story begin" }
      case "interlude":
        return {
          title: "How to play",
          subtitle: story.copy.howToPlay.join(" "),
        }
      case "round-one":
      case "round-two":
        return { title: part.title, subtitle: part.setup }
      case "top-pick":
        return { title: part.questions[Number(current)].storyRole }
      case "story-assembly":
      case "story-live":
        return {
          title:
            preset === "story-live"
              ? "Story time"
              : "Time to create your story",
          subtitle: part.storyPrompt,
          storyRoles: part.questions.map((q) => q.storyRole),
        }
      case "grand-finale":
        return {
          title: story.copy.finaleTitle,
          subtitle: story.copy.finaleSubtitle,
        }
      default:
        return {}
    }
  }
  const scene = (
    preset: string,
    round: number,
    {
      suffix = "main",
      durationMs = 10000,
      advance = "manual",
    }: {
      suffix?: string | number
      durationMs?: number
      advance?: "auto" | "manual"
    } = {},
  ): TadaShowV1["cards"][number] => ({
    ...storySceneCopy(preset, round, suffix),
    key: `${preset}-${round}-${suffix}`,
    kind: "animation",
    preset,
    round,
    durationMs,
    advance,
  })
  const cards: TadaShowV1["cards"] = [
    scene("grand-opening", 1, {
      suffix: "intro",
      durationMs: 8000,
    }),
    scene("interlude", 1),
  ]
  for (const round of [1, 2]) {
    cards.push(scene(round === 1 ? "round-one" : "round-two", round))
    questions.slice((round - 1) * 5, round * 5).forEach((question, index) => {
      cards.push(
        question,
        scene("tie-break", round, { suffix: index }),
        scene("top-pick", round, { suffix: index }),
      )
    })
    cards.push(
      scene("story-assembly", round, { durationMs: 31000 }),
      scene("story-live", round, { durationMs: 60000 }),
    )
  }
  cards.push(scene("grand-finale", 2))

  return cards
}

/** Keys, questions and pacing match the published game; only the staging is new. */
function makeAroundTheWorldCards(
  title: string,
  questions: Round[],
): TadaShowV1["cards"] {
  return [
    {
      key: "welcome",
      kind: "opening",
      title,
      durationMs: 4000,
      advance: "auto",
    },
    {
      key: "how-to-play",
      kind: "animation",
      preset: "phone-instructions",
      durationMs: 5000,
      advance: "manual",
    },
    ...questions.slice(0, 4),
    {
      key: "halfway",
      kind: "transition",
      title: "The journey continues",
      aroundTheWorld: "midpoint",
      durationMs: 2500,
      advance: "auto",
    },
    ...questions.slice(4),
    {
      key: "final-scores",
      kind: "leaderboard",
      title: "Top explorers",
      durationMs: 6000,
      advance: "manual",
    },
    {
      key: "thank-you",
      kind: "closing",
      title: AROUND_THE_WORLD_WINNER_TITLE,
      durationMs: 5000,
      advance: "manual",
    },
  ]
}

function catalogueThemeVersion(id: string) {
  if (id === numberQuestCoverArt.id) {
    return numberQuestTemplateThemeVersion
  }

  if (id === "story-builder") {
    return "1.3.0"
  }

  if (id === "around-the-world") {
    return AROUND_THE_WORLD_THEME_VERSION
  }

  if (id === "time-travellers") {
    return "1.1.0"
  }

  return currentOriginalThemeVersion(id)
}

function makeShow(metadata: PublicDemoMetadata): PublicDemo["show"] {
  if (metadata.id === "office-plot-twist") {
    const show = tadaShowV1Schema.parse(officeSource)
    delete show.note
    const theme = show.defaults?.showTheme
    if (!theme) throw new Error("Office Plot Twist requires its native theme")
    return { ...show, defaults: { ...show.defaults, showTheme: theme } }
  }
  const celebration = celebrationGame(metadata.id)

  if (celebration) {
    return celebrationShow(celebration)
  }

  const questions = structuredClone(rounds[metadata.id])

  if (metadata.id === "great-guessoff") {
    for (const question of questions) {
      question.timeSeconds = 20
    }
  }

  const allSurvey = questions.every((card) => card.kind === "survey")
  let transitionTitle =
    metadata.id === "story" ? "The adventure continues" : "Keep the momentum"

  if (metadata.id === "great-guessoff") {
    transitionTitle = "Round 2"
  }

  const makeCards = (): TadaShowV1["cards"] => {
    if (metadata.id === "number-quest") {
      return makeNumberQuestCards(metadata.title)
    }

    if (metadata.id === "story") {
      return storyBuilderCards(questions, metadata.title)
    }

    if (metadata.id === "family-mixup") {
      return makeFamilyMixupCards(metadata, questions)
    }

    if (
      isOriginalThemeId(metadata.themeId) &&
      metadata.themeId !== "school-files"
    ) {
      return makeOriginalThemeCards(metadata, questions)
    }

    if (metadata.id === "around-the-world") {
      return makeAroundTheWorldCards(metadata.title, questions)
    }

    return [
      {
        key: "welcome",
        kind: "opening",
        title: metadata.id === "classroom" ? "Class Files" : metadata.title,
        ...(metadata.id === "great-guessoff"
          ? {}
          : {
              subtitle:
                metadata.id === "story"
                  ? "One room. Eight choices. A story made together."
                  : "Choose your answer. Share the moment.",
            }),
        durationMs: 4000,
        advance: "auto",
      },
      ...questions.slice(0, 4),
      {
        key: "halfway",
        kind: "transition",
        title: transitionTitle,
        ...(metadata.id === "great-guessoff"
          ? {}
          : {
              description:
                metadata.id === "story"
                  ? "Our hero needs your imagination for the next chapter."
                  : "There is still time for a surprise.",
            }),
        durationMs: 2500,
        advance: "auto",
      },
      ...questions.slice(4),
      ...(allSurvey
        ? [
            {
              key: "our-choices",
              kind: "answerRecap" as const,
              title:
                metadata.id === "story"
                  ? "Our story choices"
                  : "The room has spoken",
              mode: "mostSelected" as const,
              maxItemsPerPage: 4,
              showCounts: true,
              showPercentages: true,
              durationMs: 10000,
              advance: "manual" as const,
            },
          ]
        : [
            {
              key: "final-scores",
              kind: "leaderboard" as const,
              title:
                metadata.id === "great-guessoff"
                  ? "Final scores"
                  : "Your moment to shine",
              durationMs: 6000,
              advance: "manual" as const,
            },
          ]),
      {
        key: "thank-you",
        kind: "closing",
        title:
          metadata.id === "story"
            ? "Every great story starts together"
            : "Thanks for playing together!",
        ...(metadata.id === "great-guessoff" ||
        metadata.themeId === "school-files"
          ? {}
          : { subtitle: "Keep the laughter. Take the memories." }),
        durationMs: 5000,
        advance: "manual",
      },
    ]
  }

  return {
    format: "tada-show",
    version: 1,
    title: metadata.title,
    posterUrl: metadata.coverUrl,
    baseGameMode: allSurvey ? "survey" : "quiz",
    settings: [],
    defaults: {
      showTheme: {
        id: metadata.themeId,
        version: catalogueThemeVersion(metadata.themeId),
        overrides: {},
      },
    },
    cards: makeCards(),
  }
}

/** Internal historical samples only, never a public preview or install admission. */
export function getAuthoredDemo(id: string): PublicDemo | undefined {
  const metadata = authoredDemoCatalogue.find((item) => item.id === id)

  return metadata ? { metadata, show: makeShow(metadata) } : undefined
}

/** Editor-only guidance must not be sent to spectators. */
export function staffEditableShow(): PublicDemo["show"] {
  const show = tadaShowV1Schema.parse({
    ...staffSource,
    title: staffGame.title,
    posterUrl: staffGame.coverUrl,
    defaults: {
      showTheme: { id: staffGame.themeId, version: "1.0.0", overrides: {} },
    },
  })

  const theme = show.defaults?.showTheme

  if (!theme) {
    throw new Error("Staff Party requires a validated show theme")
  }

  return { ...show, defaults: { ...show.defaults, showTheme: theme } }
}

/** Every public caller receives a fresh, explicitly admitted game. */
export function getPublicDemo(id: string): PublicDemo | undefined {
  if (id === staffGame.id) {
    const show = staffEditableShow()
    delete show.note
    for (const card of show.cards) {
      if ("note" in card) {
        delete card.note
      }

      if (card.kind === "quiz" || card.kind === "survey") {
        card.question = staffAudienceText(card.question)
        for (const answer of card.answers) {
          answer.text = staffAudienceText(answer.text)
        }
      }
    }

    return { metadata: staffGame, show }
  }

  const metadata = publicDemoCatalogue.find((item) => item.id === id)

  if (!metadata) {
    return undefined
  }

  const show = celebrationAudienceContent(makeShow(metadata), metadata.id)

  if (metadata.id === "through-the-years") {
    for (const card of show.cards) {
      if (card.kind === "opening" || card.kind === "transition") {
        const copy = throughTheYearsSceneCopy(card)
        card.title = copy.title ?? card.title

        // Absent copy must stay absent: published previews are strict JSON.
        if (card.kind === "opening" && card.subtitle) {
          card.subtitle = copy.subtitle
        } else if (card.kind === "transition" && card.description) {
          card.description = copy.subtitle
        }
      }
    }
  }

  return { metadata, show }
}
