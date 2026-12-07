import type { ApprovedThemeId } from "../show-themes/approved-theme-versions"
import { poll, quiz, type Round } from "./public-demo-authoring"

/** Original authored rounds, mixed with the existing six to make three acts. */
const additions: Record<ApprovedThemeId, Round[]> = {
  "royal-quiz": [
    quiz(
      "royal-canals",
      "Which Italian city is famous for its canals and gondolas?",
      {
        answers: ["Venice", "Milan", "Turin", "Bologna"],
        correct: 1,
      },
    ),
    quiz(
      "royal-square",
      "Which shape has four equal sides and four right angles?",
      {
        answers: ["Circle", "Triangle", "Square", "Star"],
        pictures: ["circle", "triangle", "square", "star"],
        correct: 3,
      },
    ),
    poll(
      "royal-speciality",
      "Which round would you choose for a royal challenge?",
      {
        answers: [
          "Wordplay",
          "Picture puzzles",
          "Quick calculations",
          "Logic clues",
        ],
      },
    ),
    quiz(
      "royal-clock",
      "The banquet starts at 1:35. You arrive 50 minutes later. What time is it?",
      {
        answers: ["2:15", "2:25", "2:35", "2:45"],
        correct: 2,
      },
    ),
    quiz("royal-mirror", "Which word reads the same forwards and backwards?", {
      answers: ["CROWN", "ROYAL", "LEVEL", "JEWEL"],
      correct: 3,
    }),
    quiz("royal-circle", "Which pictured shape has no corners?", {
      answers: ["Triangle", "Star", "Square", "Circle"],
      pictures: ["triangle", "star", "square", "circle"],
      correct: 4,
    }),
    poll(
      "royal-prize",
      "The winner gets to choose the celebration. What should it be?",
      {
        answers: [
          "A magnificent feast",
          "A mystery outing",
          "A games night",
          "A quiet day off",
        ],
      },
    ),
    quiz(
      "royal-portion",
      "Twenty-four invitations are shared equally among three messengers. How many each?",
      {
        answers: ["6", "8", "9", "12"],
        correct: 2,
      },
    ),
    quiz(
      "royal-direction",
      "Face north and turn clockwise through three quarter turns. Which way do you face?",
      {
        answers: ["North", "East", "South", "West"],
        correct: 4,
      },
    ),
    quiz("royal-cube", "A cube-shaped gift has how many flat faces?", {
      answers: ["4", "5", "6", "8"],
      correct: 3,
    }),
    poll("royal-strength", "What has helped you most in this challenge?", {
      answers: [
        "A good memory",
        "Spotting patterns",
        "Calm thinking",
        "An inspired guess",
      ],
    }),
    quiz(
      "royal-final-vault",
      "Four boxes hold 7 jewels each. Five jewels go on the crown. How many remain?",
      {
        answers: ["18", "21", "23", "28", "33"],
        correct: 3,
      },
    ),
  ],
  "neon-arcade": [
    quiz("neon-berry", "Botanically, which of these fruits is a berry?", {
      answers: ["Banana", "Apple", "Cherry", "Mango"],
      correct: 1,
    }),
    quiz(
      "neon-route",
      "Move 5 spaces right, 2 left, then 3 right. How far right of the start are you?",
      {
        answers: ["4", "5", "6", "10"],
        correct: 3,
      },
    ),
    poll("neon-powerup", "Pick one power-up for a tricky round.", {
      answers: [
        "Extra thinking time",
        "A helpful hint",
        "One answer removed",
        "Ask a teammate",
      ],
    }),
    quiz(
      "neon-checkpoint",
      "You need 15 seconds to open each gate. How many gates can you open in 2 minutes?",
      {
        answers: ["4", "6", "8", "10"],
        correct: 3,
      },
    ),
    quiz(
      "neon-word-swap",
      "Which word can be made by rearranging every letter in ALERT?",
      {
        answers: ["LATER", "LARGE", "LEARN", "TRAIL"],
        correct: 1,
      },
    ),
    quiz(
      "neon-control",
      "Press UP, RIGHT, DOWN, LEFT once each. Where do you finish on a square grid?",
      {
        answers: [
          "One square up",
          "One square right",
          "At the start",
          "Two squares left",
        ],
        correct: 3,
      },
    ),
    poll("neon-role", "What is your role in a co-op arcade team?", {
      answers: [
        "The quick thinker",
        "The careful planner",
        "The morale booster",
        "The surprise finisher",
      ],
    }),
    quiz(
      "neon-charge-percent",
      "A charge meter has 8 equal bars. Six are lit. What fraction is charged?",
      {
        answers: ["One quarter", "One half", "Three quarters", "All of it"],
        correct: 3,
      },
    ),
    quiz(
      "neon-odd-code",
      "Four codes are powers of 2. Which is the odd one out?",
      {
        answers: ["2", "4", "8", "12", "16"],
        correct: 4,
      },
    ),
    quiz(
      "neon-icon",
      "Which icon belongs to a vehicle that travels on rails?",
      {
        answers: ["Bicycle", "Boat", "Train", "Rocket"],
        pictures: ["bicycle", "boat", "train", "rocket"],
        correct: 3,
      },
    ),
    poll("neon-victory", "Choose the team's victory celebration.", {
      answers: [
        "A giant high-five",
        "A victory pose",
        "A dramatic bow",
        "Straight into a rematch",
      ],
    }),
    quiz(
      "neon-final-gate",
      "Four checkpoints award 25 points each, then the final gate awards 50. Total?",
      {
        answers: ["100", "125", "150", "175"],
        correct: 3,
      },
    ),
  ],
  "retro-tv": [
    quiz("retro-vhs", "Which device plays a VHS cassette?", {
      answers: ["A VCR", "A fax machine", "A typewriter", "A pager"],
      correct: 1,
    }),
    quiz("retro-rewind", "What does REWIND do to a tape?", {
      answers: [
        "Moves it backwards",
        "Makes it louder",
        "Records new sound",
        "Ejects it",
      ],
      correct: 1,
    }),
    poll("retro-evening", "Choose an evening without a smartphone.", {
      answers: [
        "Board games",
        "A favourite record",
        "A homemade quiz",
        "Writing to a friend",
      ],
    }),
    quiz(
      "retro-cassette",
      "A cassette holds 45 minutes on each of its two sides. Total playing time?",
      {
        answers: ["45 minutes", "60 minutes", "90 minutes", "120 minutes"],
        correct: 3,
      },
    ),
    quiz(
      "retro-on-air",
      "A studio's ON AIR light comes on. What does it mean?",
      {
        answers: [
          "The lift is ready",
          "Broadcasting is in progress",
          "The room is empty",
          "The lights need changing",
        ],
        correct: 2,
      },
    ),
    quiz(
      "retro-picture",
      "Which pictured object usually has two wheels and pedals?",
      {
        answers: ["Train", "Boat", "Bicycle", "Rocket"],
        pictures: ["train", "boat", "bicycle", "rocket"],
        correct: 3,
      },
    ),
    poll("retro-bring-back", "Which older habit would you bring back?", {
      answers: [
        "Printed photo albums",
        "Handwritten letters",
        "Family quiz nights",
        "Browsing a record shop",
      ],
    }),
    quiz(
      "retro-anagram",
      "Which word uses exactly the same letters as LISTEN?",
      {
        answers: ["SILENT", "LITTLE", "TINSELLED", "LISTED"],
        correct: 1,
      },
    ),
    quiz(
      "retro-bulbs",
      "The studio bulbs repeat red, amber, green. What colour is the eleventh bulb?",
      {
        answers: ["Red", "Amber", "Green", "Blue"],
        correct: 2,
      },
    ),
    quiz(
      "retro-weather",
      "Which prop would keep the rain off you on the way to the studio?",
      {
        answers: ["A balloon", "A leaf", "An umbrella", "A star"],
        pictures: ["balloon", "leaf", "umbrella", "star"],
        correct: 3,
      },
    ),
    poll("retro-host", "Which job would you choose on a vintage quiz show?", {
      answers: [
        "The host",
        "The camera operator",
        "The scorekeeper",
        "The contestant",
      ],
    }),
    quiz(
      "retro-finale",
      "Three programme clips last 7, 8 and 9 minutes. How long altogether?",
      {
        answers: ["21 minutes", "22 minutes", "24 minutes", "27 minutes"],
        correct: 3,
      },
    ),
  ],
  "magic-storybook": [
    poll("story-map", "What kind of map should our adventurers take?", {
      answers: [
        "A map that changes at sunrise",
        "A map drawn by friendly birds",
        "A map stitched onto a scarf",
        "A map hidden inside a song",
      ],
    }),
    quiz(
      "story-dragon",
      "Which creature traditionally breathes fire in legends?",
      {
        answers: ["Dragon", "Unicorn", "Dolphin", "Owl"],
        correct: 1,
      },
    ),
    poll(
      "story-companion",
      "What should our companion carry for the journey?",
      {
        answers: [
          "A bottomless picnic basket",
          "A notebook of good ideas",
          "A blanket that floats",
          "A pocket-sized umbrella",
        ],
      },
    ),
    quiz(
      "story-gate-shape",
      "A sign says: choose the shape with exactly three sides. Which opens the gate?",
      {
        answers: ["Circle", "Square", "Triangle", "Star"],
        pictures: ["circle", "square", "triangle", "star"],
        correct: 3,
      },
    ),
    poll(
      "story-weather",
      "A curious cloud offers to help. What should it do?",
      {
        answers: [
          "Shade the path",
          "Make a rainbow signpost",
          "Water the thirsty flowers",
          "Float us across the stream",
        ],
      },
    ),
    quiz(
      "story-stones",
      "The stepping stones read 2, 4, 8, 16. What number comes next?",
      {
        answers: ["18", "24", "30", "32"],
        correct: 4,
      },
    ),
    poll("story-gift", "Choose a small gift to thank a helpful stranger.", {
      answers: [
        "A seed for a glowing flower",
        "A beautifully written note",
        "A jar of warm sunlight",
        "A tiny hand-drawn book",
      ],
    }),
    quiz(
      "story-rhyme",
      "Finish the spell with a rhyme: 'Shine your light throughout the …'",
      {
        answers: ["Day", "Night", "Wood", "Sky"],
        correct: 2,
      },
    ),
    poll("story-home", "How should the library welcome everyone home?", {
      answers: [
        "With a wall of drawings",
        "With a lantern parade",
        "With a shared story circle",
        "With a feast for all the helpers",
      ],
    }),
    quiz(
      "story-shelves",
      "Three shelves each hold five storybooks. How many books are there?",
      {
        answers: ["8", "10", "15", "20"],
        correct: 3,
      },
    ),
    poll(
      "story-title",
      "Choose the title for the adventure we made together.",
      {
        answers: [
          "The Lantern That Led Us Home",
          "The Library Beyond the Clouds",
          "A Little Light, A Big Adventure",
          "The Day Every Voice Mattered",
        ],
      },
    ),
    quiz(
      "story-final-word",
      "The final lock needs the opposite of CLOSED. Which word opens it?",
      {
        answers: ["SHUT", "OPEN", "HIDDEN", "QUIET"],
        correct: 2,
      },
    ),
  ],
  "sports-arena": [
    // IFAB Law 3.1, checked 29 November 2026: standard association football.
    quiz(
      "arena-football",
      "In standard association football, what is the maximum number of players from one team on the field?",
      {
        answers: ["9", "10", "11", "12"],
        correct: 3,
      },
    ),
    quiz("arena-laps", "A training lap is 250 metres. How far are four laps?", {
      answers: ["500 m", "750 m", "1,000 m", "1,250 m"],
      correct: 3,
    }),
    poll("arena-skill", "Which skill would you bring to a new team?", {
      answers: ["Speed", "Accuracy", "Strategy", "Encouragement"],
    }),
    quiz(
      "arena-clock-finish",
      "The clock shows 1:40. Forty seconds pass. What does it show?",
      {
        answers: ["1:80", "2:00", "2:20", "2:40"],
        correct: 3,
      },
    ),
    quiz(
      "arena-ranking",
      "Maya finishes before Leo. Sam finishes after Leo. Who finishes second?",
      {
        answers: ["Maya", "Leo", "Sam"],
        correct: 2,
      },
    ),
    quiz("arena-wheels", "Which pictured vehicle is used in cycling?", {
      answers: ["Boat", "Train", "Rocket", "Bicycle"],
      pictures: ["boat", "train", "rocket", "bicycle"],
      correct: 4,
    }),
    poll("arena-team-name", "Choose an arena nickname for our group.", {
      answers: [
        "The Lightning Crew",
        "The Clever Comets",
        "The Brave Bears",
        "The Unstoppables",
      ],
    }),
    quiz(
      "arena-average",
      "A runner covers 12 km in 3 hours at a steady speed. How many km per hour?",
      {
        answers: ["3", "4", "6", "9"],
        correct: 2,
      },
    ),
    quiz(
      "arena-comeback",
      "The scoreboard is 18–24. How many points does the trailing team need to draw level?",
      {
        answers: ["4", "5", "6", "7"],
        correct: 3,
      },
    ),
    quiz(
      "arena-practice",
      "A drill has four 30-second efforts and three 10-second rests. Total time?",
      {
        answers: ["120 seconds", "130 seconds", "150 seconds", "160 seconds"],
        correct: 3,
      },
    ),
    poll("arena-moment", "What makes a sporting moment memorable to you?", {
      answers: [
        "A remarkable comeback",
        "Great teamwork",
        "A personal best",
        "Good sportsmanship",
      ],
    }),
    quiz(
      "arena-final-relay",
      "Three relay legs take 24, 26 and 25 seconds. What is the team's total?",
      {
        answers: ["65 seconds", "70 seconds", "75 seconds", "80 seconds"],
        correct: 3,
      },
    ),
  ],
  "mystery-noir": [
    quiz(
      "noir-key",
      "The note says: 'Use the metal key, not the code, coin or lever.' What opens the vault?",
      {
        answers: ["Golden key", "Crystal code", "Silver coin", "Red lever"],
        correct: 1,
      },
    ),
    quiz(
      "noir-symbol",
      "The witness drew a shape with four equal sides and four right angles. Which clue matches?",
      {
        answers: ["Circle", "Star", "Square", "Triangle"],
        pictures: ["circle", "star", "square", "triangle"],
        correct: 3,
      },
    ),
    poll("noir-detective", "Which detective tool would you choose first?", {
      answers: ["A notebook", "A magnifying glass", "A map", "A good question"],
    }),
    quiz(
      "noir-train",
      "A train leaves at 8:20 and arrives 35 minutes later. What is the arrival time?",
      {
        answers: ["8:45", "8:50", "8:55", "9:05"],
        correct: 3,
      },
    ),
    quiz(
      "noir-envelope",
      "Of three envelopes, only the blue one is empty. Which statement must be true?",
      {
        answers: [
          "All envelopes are empty",
          "The blue envelope contains nothing",
          "The red envelope is empty",
          "No envelope is empty",
        ],
        correct: 2,
      },
    ),
    quiz(
      "noir-rain",
      "The missing object kept the witness dry in the rain. Which picture fits?",
      {
        answers: ["Balloon", "Umbrella", "Leaf", "Cloud"],
        pictures: ["balloon", "umbrella", "leaf", "cloud"],
        correct: 2,
      },
    ),
    poll(
      "noir-location",
      "Where should our fictional detectives investigate next?",
      {
        answers: [
          "The old clock shop",
          "The quiet reading room",
          "The railway office",
          "The rooftop garden",
        ],
      },
    ),
    quiz(
      "noir-number",
      "A three-digit code has digits 4, 2 and 7, in increasing order. What is it?",
      {
        answers: ["247", "274", "427", "742"],
        correct: 1,
      },
    ),
    quiz(
      "noir-door",
      "Door A is left of B. Door C is right of B. Which door is in the middle?",
      {
        answers: ["A", "B", "C"],
        correct: 2,
      },
    ),
    quiz(
      "noir-letter",
      "The sequence is A, C, E, G. Which letter comes next?",
      {
        answers: ["H", "I", "J", "K", "L"],
        correct: 2,
      },
    ),
    poll("noir-instinct", "What kind of clue do you usually notice first?", {
      answers: [
        "A missing detail",
        "A number pattern",
        "A strange choice of words",
        "Something in the picture",
      ],
    }),
    quiz(
      "noir-final-code",
      "The final code is 8 × 4, then minus the number of sides on a triangle. What is it?",
      {
        answers: ["24", "28", "29", "35"],
        correct: 3,
      },
    ),
  ],
}

export const approvedThemeActTitles: Record<
  ApprovedThemeId,
  readonly string[]
> = {
  "royal-quiz": [
    "The Grand Entrance",
    "The Royal Challenge",
    "The Crown Awaits",
  ],
  "neon-arcade": ["Power On", "Combo Circuit", "The Final Gate"],
  "retro-tv": ["Tune In", "Turn Back the Dial", "The Grand Finale"],
  "magic-storybook": [
    "An Unexpected Visitor",
    "Follow the Lantern",
    "The Way Home",
  ],
  "sports-arena": ["The Warm-Up", "Raise Your Game", "The Championship Round"],
  "mystery-noir": ["The First Clue", "Follow the Evidence", "Crack the Case"],
}

export function expandApprovedThemeRounds(
  family: ApprovedThemeId,
  existing: Round[],
): Round[] {
  const extra = additions[family]
  // Two original rounds plus four authored additions per act. Storybook uses
  // this same order to place two real scored riddles among four audience votes.

  return [0, 1, 2].flatMap((act) => [
    extra[act * 4 + (family === "magic-storybook" ? 1 : 0)],
    existing[act * 2],
    extra[act * 4 + (family === "magic-storybook" ? 0 : 1)],
    existing[act * 2 + 1],
    extra[act * 4 + 2],
    extra[act * 4 + 3],
  ])
}
