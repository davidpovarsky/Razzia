export interface Faq {
  question: string
  answer: string
  homeOrder?: number
  link?: { label: string; href: string }
}

export const faqGroups: ReadonlyArray<{
  title: string
  questions: readonly Faq[]
}> = [
  {
    title: "Getting started",
    questions: [
      {
        homeOrder: 1,
        question: "Do I need internet access?",
        answer:
          "Yes. The host's computer or laptop needs an internet connection throughout the game. Guests playing by telephone do not need internet access.",
      },
      {
        homeOrder: 2,
        question: "Can guests use kosher phones?",
        answer:
          "Yes! Guests can join and answer questions using an ordinary telephone keypad. No smartphone, app or player account is required for telephone participation.",
      },
      {
        homeOrder: 5,
        question: "How much does it cost?",
        answer: "Choose a package based on the number of people playing.",
        link: { label: "Pricing", href: "/?view=pricing" },
      },
      {
        question: "Who needs an account?",
        answer:
          "The host needs a Tadazz account to save or host a game. Guests can join without an account, and anyone can preview ready-made games.",
        link: { label: "Browse ready-made games", href: "/?view=store" },
      },
    ],
  },
  {
    title: "Creating your game",
    questions: [
      {
        homeOrder: 3,
        question: "Can I personalize a ready-made game?",
        answer:
          "Yes. Change the questions, answers, names, pictures and design to suit your occasion.",
      },
      {
        homeOrder: 4,
        question: "Can I practise before my event?",
        answer:
          "Of course! Preview your game privately before your guests arrive.",
        link: { label: "My Games", href: "/studio/games" },
      },
      {
        question: "How do I create or import questions?",
        answer:
          "Open Create a game to write a quiz or import an Excel workbook. Download the example first so you can match its columns, then review the questions in the editor.",
        link: { label: "Create a game", href: "/studio/create" },
      },
    ],
  },
  {
    title: "Hosting your event",
    questions: [
      {
        question: "What equipment do I need?",
        answer:
          "Use an internet-connected computer and a projector or large screen. If you are playing music or sound effects, connect and test your speakers before guests arrive.",
      },
      {
        question: "How do guests join?",
        answer:
          "Open the waiting room. Guests can call the displayed number and enter the room PIN, or join on the web using the QR code or link when web joining is enabled.",
      },
      {
        question: "Can guests play as teams?",
        answer:
          "Yes. Teams can discuss each answer together and submit one answer using a shared phone or browser.",
      },
      {
        question: "What if a guest cannot join?",
        answer:
          "Check that the waiting room is open and that they are using the number and PIN shown for this game. If web joining is enabled, they can also try the QR code or link.",
      },
    ],
  },
]
