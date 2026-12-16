import type { AuthoredCard } from "../show-authoring-schema"
import cubeNets from "./number-quest-cube-nets.json" with { type: "json" }
import { quiz } from "./public-demo-authoring"

type Question = [
  key: string,
  prompt: string,
  choices: string[],
  correct: number,
  explanation: string,
]

const rounds: Array<{
  title: string
  subtitle: string
  questions: Question[]
}> = [
  {
    title: "Number Power",
    subtitle: "Make every number count.",
    questions: [
      [
        "addition",
        "What is 48 + 27?",
        ["65", "73", "75", "85"],
        3,
        "48 + 20 = 68. Add 7 to get 75.",
      ],
      [
        "place-value",
        "What is the value of the digit 7 in 47,326?",
        ["70", "7,000", "700", "70,000"],
        2,
        "The 7 is in the thousands column, so it represents 7,000.",
      ],
      [
        "multiply",
        "What is 15 × 12?",
        ["180", "150", "165", "200"],
        1,
        "15 × 10 = 150 and 15 × 2 = 30. Add them to get 180.",
      ],
      [
        "divisibility",
        "Which of these numbers is divisible by both 3 and 5?",
        ["24", "40", "42", "45"],
        4,
        "45 ÷ 3 = 15 and 45 ÷ 5 = 9. Every other choice fails one of the two tests.",
      ],
      [
        "missing-factor",
        "What number must replace the question mark: 8 × ? = 96?",
        ["8", "10", "12", "14"],
        3,
        "Divide 96 by 8 to get 12.",
      ],
    ],
  },
  {
    title: "Shape Shift",
    subtitle: "Look at things from a different angle.",
    questions: [
      [
        "cube-edges",
        "How many edges does a cube have?",
        ["6", "8", "12", "16"],
        3,
        "Count four top edges, four bottom edges and four vertical edges: 12 in all.",
      ],
      [
        "area",
        "A rectangle is 8 cm long and 5 cm wide. What is its area?",
        ["40 cm²", "26 cm²", "13 cm²", "80 cm²"],
        1,
        "There are 5 rows of 8 unit squares. 8 × 5 = 40 cm².",
      ],
      [
        "symmetry",
        "Which of these shapes has exactly two lines of symmetry?",
        ["Square", "Circle", "Equilateral triangle", "Non-square rectangle"],
        4,
        "A non-square rectangle has one horizontal and one vertical line. A square has 4, an equilateral triangle 3, and a circle infinitely many.",
      ],
      [
        "triangle",
        "Two angles in a triangle measure 50° and 60°. What is the third angle?",
        ["60°", "70°", "80°", "90°"],
        2,
        "The angles add up to 180°. Subtract 50° and 60° to get 70°.",
      ],
      [
        "cube-net",
        "Which of these four arrangements folds into a cube?",
        ["Option 1", "Option 2", "Option 3", "Option 4"],
        2,
        "The four squares in the row form the four side faces. The other two squares close the top and bottom.",
      ],
    ],
  },
  {
    title: "Pieces of the Whole",
    subtitle: "Sometimes the little pieces make the biggest difference.",
    questions: [
      [
        "equivalent-fraction",
        "Which fraction is equivalent to 1/2?",
        ["2/3", "3/5", "4/8", "5/12"],
        3,
        "Divide both the numerator and the denominator of 4/8 by 4 to get 1/2.",
      ],
      [
        "quarter",
        "What is 25% of 80?",
        ["15", "20", "25", "40"],
        2,
        "25% is one fourth. Split 80 into four equal parts of 20.",
      ],
      [
        "largest",
        "Which number is the largest?",
        ["0.7", "2/3", "70%", "3/4"],
        4,
        "The choices are 0.7, 0.666…, 0.7 and 0.75. The largest is 0.75, or 3/4.",
      ],
      [
        "sale",
        "A £40 item is reduced by 15%. What is the new price?",
        ["£34", "£25", "£30", "£36"],
        1,
        "10% of £40 is £4 and 5% is £2. Subtract the £6 discount to get £34.",
      ],
      [
        "add-fractions",
        "What is 1/3 + 1/6?",
        ["1/9", "2/9", "1/2", "2/3"],
        3,
        "1/3 is 2/6. Add 1/6 to get 3/6, which is 1/2.",
      ],
    ],
  },
  {
    title: "Crack the Code",
    subtitle: "It’s not just about what you know. It’s how you think.",
    questions: [
      [
        "sequence",
        "What comes next: 3, 6, 12, 24…?",
        ["30", "36", "42", "48"],
        4,
        "Each number is double the previous one. 24 × 2 = 48.",
      ],
      [
        "algebra",
        "If 3x + 5 = 20, what is x?",
        ["3", "5", "7", "15"],
        2,
        "Subtract 5 from both sides to get 3x = 15. Divide by 3 to get x = 5. Check: 3 × 5 + 5 = 20.",
      ],
      [
        "probability",
        "A bag contains three red balls and seven blue balls. What is the probability of randomly choosing a red ball?",
        ["3/10", "3/7", "7/10", "1/3"],
        1,
        "Three of the ten equally likely balls are red, so the probability is 3/10.",
      ],
      [
        "handshakes",
        "Five people each shake hands with every other person exactly once. How many handshakes are there?",
        ["5", "8", "10", "20"],
        3,
        "Each of five people shakes four hands. Divide 5 × 4 by 2 because each handshake is counted twice.",
      ],
      [
        "balance",
        "A square and a triangle together weigh 14 kg. Two squares and one triangle weigh 22 kg. How much does the triangle weigh?",
        ["4 kg", "6 kg", "8 kg", "10 kg"],
        2,
        "Subtract the first total from the second: one square weighs 8 kg. The triangle weighs 14 − 8 = 6 kg. Both totals check: 8 + 6 = 14 and 8 + 8 + 6 = 22.",
      ],
    ],
  },
]

function authoredQuestion(
  title: string,
  [key, prompt, answers, correct]: Question,
) {
  const card = quiz(`number-quest-${key}`, prompt, { answers, correct })

  if (key === "cube-net") {
    card.answers = card.answers.map((answer, index) => ({
      ...answer,
      display: "image",
      imageUrl: `/tadazz-show/number-quest/cube-net-${index + 1}.webp`,
      alt: cubeNets[index].description,
    }))
  }

  return { ...card, category: title }
}

export const numberQuestRounds = rounds.flatMap(({ title, questions }) =>
  questions.map((question) => authoredQuestion(title, question)),
)

export function makeNumberQuestCards(title: string): AuthoredCard[] {
  const manual = { durationMs: 5000, advance: "manual" } as const

  return [
    {
      ...manual,
      key: "welcome",
      kind: "opening",
      title,
      subtitle: "The Ultimate Maths Challenge · Think it. Solve it. Score it.",
    },
    {
      ...manual,
      key: "how-to-play",
      kind: "transition",
      title: "How to Play",
      description:
        "Think about the challenge, solve it, then submit your answer when voting is open.",
    },
    ...rounds.flatMap(
      ({ title: roundTitle, subtitle, questions }, round): AuthoredCard[] => [
        {
          ...manual,
          key: `round-${round + 1}`,
          kind: "transition",
          title: roundTitle,
          description: subtitle,
        },
        ...questions.flatMap((question): AuthoredCard[] => {
          const [key, , , , explanation] = question

          return [
            ...(key === "balance"
              ? [
                  {
                    ...manual,
                    key: "final-challenge",
                    kind: "transition" as const,
                    title: "One Final Challenge!",
                  },
                ]
              : []),
            authoredQuestion(roundTitle, question),
            {
              ...manual,
              key: `solution-${key}`,
              kind: "transition",
              title: "Here’s How It Works",
              description: explanation,
            },
          ]
        }),
      ],
    ),
    {
      ...manual,
      key: "closing",
      kind: "closing",
      title: "Challenge Complete!",
      subtitle: "Great minds keep asking questions.",
    },
  ]
}
