import { poll, quiz } from "./public-demo-authoring"

const vote = (key: string, question: string, answers: string[]) =>
  poll(key, question, { answers })

// Bracketed names and details are prompts for the host to replace before an event.
export const occasionRounds = {
  "couple-quiz": [
    vote("meeting", "Where do you think [Name] and [Name] first met?", [
      "At a family event",
      "Through friends",
      "At work",
      "Somewhere unexpected",
    ]),
    vote("first-impression", "What did [Name] notice first about [Partner]?", [
      "Their smile",
      "Their sense of humour",
      "Their kindness",
      "Their confidence",
    ]),
    vote("planning", "Who is more likely to plan an outing a month ahead?", [
      "[Name]",
      "[Partner]",
      "Both of them",
      "Neither of them",
    ]),
    vote("meal", "What is [Partner] most likely to order on a night out?", [
      "[Dish 1]",
      "[Dish 2]",
      "[Dish 3]",
      "[Dish 4]",
    ]),
    vote("hobbies", "What should they take up together?", [
      "Cooking",
      "Walking",
      "Gardening",
      "Making music",
    ]),
    vote("toast", "Which wish should we give the happy couple?", [
      "Years of laughter",
      "Wonderful adventures",
      "A very happy home",
      "All of the above",
    ]),
  ],
  "family-files": [
    vote("together", "Which [Family name] tradition should everyone try?", [
      "[Family meal]",
      "[Holiday custom]",
      "[Family outing]",
      "[Something else]",
    ]),
    vote(
      "story",
      "Who is most likely to know the story behind an old family photo?",
      ["[Name 1]", "[Name 2]", "[Name 3]", "[Name 4]"],
    ),
    vote("kitchen", "Pick the dish every family gathering needs.", [
      "[Dish 1]",
      "[Dish 2]",
      "[Dish 3]",
      "[Dish 4]",
    ]),
    vote("group-chat", "What appears most often in our family group chat?", [
      "Photos",
      "Recipes",
      "Birthday wishes",
      "Plans that keep changing",
    ]),
    vote("family-day", "What should we do on the next family day?", [
      "Picnic",
      "Games night",
      "Photo swap",
      "Walk together",
    ]),
    vote(
      "memory",
      "Which memory should we write down for the next generation?",
      [
        "An old family recipe",
        "A travel adventure",
        "How the family grew",
        "A funny mix-up",
      ],
    ),
  ],
  "family-generations": [
    vote("home", "Which place feels most like our family’s home?", [
      "[Place 1]",
      "[Place 2]",
      "[Place 3]",
      "[Place 4]",
    ]),
    vote(
      "archive",
      "What would make the best addition to our family archive?",
      ["Old photographs", "Recorded stories", "Handwritten recipes", "Letters"],
    ),
    vote("decade", "Which decade of family stories should we revisit next?", [
      "1960s",
      "1980s",
      "2000s",
      "The past ten years",
    ]),
    vote("generations", "Which skill should one generation teach another?", [
      "Cooking",
      "Crafts",
      "Music",
      "Gardening",
    ]),
    vote("keepsake", "Which family keepsake should be photographed first?", [
      "[Keepsake 1]",
      "[Keepsake 2]",
      "[Keepsake 3]",
      "[Keepsake 4]",
    ]),
    vote("next-reunion", "What should we add to our next reunion?", [
      "A photo wall",
      "A family interview",
      "A recipe swap",
      "A generation-spanning quiz",
    ]),
  ],
  "birthday-quiz": [
    vote("treat", "Which treat would [Birthday name] pick first?", [
      "[Treat 1]",
      "[Treat 2]",
      "[Treat 3]",
      "[Treat 4]",
    ]),
    vote("day-out", "What would [Birthday name] call a perfect day?", [
      "A day outdoors",
      "A craft project",
      "A favourite meal",
      "A game night",
    ]),
    vote(
      "gift",
      "What is the best kind of birthday surprise for [Birthday name]?",
      [
        "A handmade card",
        "A surprise visitor",
        "A trip somewhere new",
        "An extra slice of cake",
      ],
    ),
    vote("song", "Which song fits [Birthday name] best?", [
      "[Song 1]",
      "[Song 2]",
      "[Song 3]",
      "[Song 4]",
    ]),
    vote("picture", "Where should we take the birthday group photo?", [
      "By the cake",
      "Outside",
      "On the dance floor",
      "In a silly pose",
    ]),
    vote("wish", "What should we wish [Birthday name] for the next year?", [
      "New adventures",
      "Lots of laughter",
      "More time together",
      "All of the above",
    ]),
  ],
  "work-quiz": [
    vote("help", "Who always knows where the spare cable is?", [
      "[Colleague 1]",
      "[Colleague 2]",
      "[Colleague 3]",
      "[Colleague 4]",
    ]),
    vote("start", "What should a new colleague learn first?", [
      "The coffee routine",
      "The team’s favourite shortcut",
      "Who to ask for help",
      "Where supplies are kept",
    ]),
    vote("desk", "Which object says the most about our team?", [
      "A notebook",
      "A whiteboard",
      "A mug",
      "A very full calendar",
    ]),
    vote("tradition", "Which team tradition deserves an award?", [
      "[Tradition 1]",
      "[Tradition 2]",
      "[Tradition 3]",
      "[Tradition 4]",
    ]),
    vote(
      "hidden-skill",
      "Which hidden skill should our staff teach at lunch?",
      ["[Skill 1]", "[Skill 2]", "[Skill 3]", "[Skill 4]"],
    ),
    vote("party", "How should we finish our next staff party?", [
      "A group photo",
      "Music",
      "Dessert",
      "One more game",
    ]),
  ],
  "team-challenge": [
    quiz("sequence", "Connect the pattern: 2, 5, 11, 23, …", {
      answers: ["34", "42", "46", "47"],
      correct: 4,
    }),
    quiz("anagram", "Which word can be rearranged to make LISTEN?", {
      answers: ["SILENT", "LITTLE", "LINES", "INLET"],
      correct: 1,
    }),
    quiz(
      "relay",
      "A team of 4 each runs 250 metres. How far do they run altogether?",
      {
        answers: ["500 metres", "750 metres", "1 kilometre", "4 kilometres"],
        correct: 3,
      },
    ),
    quiz(
      "clock",
      "One team starts at 2:40 and has 35 minutes. When does it finish?",
      {
        answers: ["3:05", "3:10", "3:15", "3:25"],
        correct: 3,
      },
    ),
    quiz("cube", "How many edges does a cube have?", {
      answers: ["6", "8", "10", "12"],
      correct: 4,
    }),
    quiz(
      "logic",
      "Every blue card is numbered. This card is blue. What must be true?",
      {
        answers: [
          "It is numbered",
          "It has the number 2",
          "It is the only card",
          "It is unnumbered",
        ],
        correct: 1,
      },
    ),
  ],
  "number-quest": [
    quiz("multiplication", "What is 7 × 8?", {
      answers: ["48", "54", "56", "64"],
      correct: 3,
    }),
    quiz("fractions", "Which is equal to one half?", {
      answers: ["2/3", "2/4", "1/3", "3/8"],
      correct: 2,
    }),
    quiz("sequence", "Which number comes next: 1, 4, 9, 16, …?", {
      answers: ["20", "24", "25", "32"],
      correct: 3,
    }),
    quiz("discount", "A £40 item costs 25% less. What is its new price?", {
      answers: ["£10", "£15", "£25", "£30"],
      correct: 4,
    }),
    quiz("remainder", "What is the remainder when 29 is divided by 5?", {
      answers: ["1", "2", "3", "4"],
      correct: 4,
    }),
    quiz(
      "shapes",
      "A rectangle is 8 cm long and 3 cm wide. What is its area?",
      {
        answers: ["11 cm²", "22 cm²", "24 cm²", "48 cm²"],
        correct: 3,
      },
    ),
    quiz("estimate", "Which number is closest to 19 × 21?", {
      answers: ["200", "300", "400", "500"],
      correct: 3,
    }),
    quiz("prime", "Which of these is prime?", {
      answers: ["15", "21", "27", "29"],
      correct: 4,
    }),
  ],
  "time-travellers": [
    quiz("pyramids", "Which ancient civilization built the pyramids at Giza?", {
      answers: ["Egyptians", "Vikings", "Aztecs", "Romans"],
      correct: 1,
    }),
    quiz(
      "movable-type",
      "Who developed a movable-type printing press in 15th-century Europe?",
      {
        answers: [
          "Isaac Newton",
          "Johannes Gutenberg",
          "Marco Polo",
          "Galileo Galilei",
        ],
        correct: 2,
      },
    ),
    quiz(
      "radio",
      "What made it possible to send voices over long distances without a wire?",
      {
        answers: ["A steam engine", "A sundial", "Radio", "A telescope"],
        correct: 3,
      },
    ),
    quiz("moon", "In which year did Apollo 11 land on the Moon?", {
      answers: ["1959", "1965", "1969", "1979"],
      correct: 3,
    }),
    quiz(
      "organizing",
      "Which object would help a historian confirm the date of an event?",
      {
        answers: [
          "A dated letter",
          "A modern toy",
          "An undated blank page",
          "A fictional map",
        ],
        correct: 1,
      },
    ),
    quiz("materials", "Which period is named for an alloy of copper and tin?", {
      answers: ["Stone Age", "Iron Age", "Bronze Age", "Ice Age"],
      correct: 3,
    }),
    quiz("trade", "What did the Silk Roads connect?", {
      answers: [
        "Trade routes across Eurasia",
        "One railway in Britain",
        "Two streets in Rome",
        "Only islands in the Pacific",
      ],
      correct: 1,
    }),
    quiz("steam", "Which transport is associated with early steam engines?", {
      answers: [
        "Jet aircraft",
        "Steam railway",
        "Electric scooter",
        "Solar car",
      ],
      correct: 2,
    }),
  ],
  "around-the-world": [
    quiz("continent", "On which continent is Kenya?", {
      answers: ["Asia", "Africa", "Europe", "South America"],
      correct: 2,
    }),
    quiz("city", "Which city is home to the Colosseum?", {
      answers: ["Athens", "Paris", "Rome", "Madrid"],
      correct: 3,
    }),
    quiz("ocean", "What is the largest ocean on Earth?", {
      answers: ["Pacific", "Atlantic", "Indian", "Arctic"],
      correct: 1,
    }),
    quiz("capital", "What is the capital of Japan?", {
      answers: ["Osaka", "Kyoto", "Seoul", "Tokyo"],
      correct: 4,
    }),
    quiz(
      "mountains",
      "Which mountain range runs along western South America?",
      {
        answers: ["Alps", "Andes", "Himalayas", "Rockies"],
        correct: 2,
      },
    ),
    quiz("equator", "What separates the Northern and Southern Hemispheres?", {
      answers: ["Equator", "Prime Meridian", "Arctic Circle", "Date Line"],
      correct: 1,
    }),
    quiz("landmark", "In which country is the Taj Mahal?", {
      answers: ["Italy", "India", "Egypt", "Peru"],
      correct: 2,
    }),
    quiz("river", "Which river runs through London?", {
      answers: ["Danube", "Nile", "Seine", "Thames"],
      correct: 4,
    }),
  ],
  "torah-quiz": [
    quiz("books", "How many books are in the Chumash?", {
      answers: ["Three", "Four", "Five", "Six"],
      correct: 3,
    }),
    quiz("first", "Which is the first book of the Torah?", {
      answers: ["Shemot", "Bereishit", "Devarim", "Bamidbar"],
      correct: 2,
    }),
    quiz("ark", "Who built an ark in the story of the flood?", {
      answers: ["Avraham", "Yitzchak", "Yaakov", "Noach"],
      correct: 4,
    }),
    quiz("shofar", "On which holiday is the shofar traditionally blown?", {
      answers: ["Rosh Hashanah", "Purim", "Shavuot", "Chanukah"],
      correct: 1,
    }),
    quiz("sukkah", "Which festival is associated with eating in a sukkah?", {
      answers: ["Pesach", "Shavuot", "Sukkot", "Purim"],
      correct: 3,
    }),
    quiz("pesach", "Which festival commemorates the Exodus from Egypt?", {
      answers: ["Pesach", "Chanukah", "Purim", "Rosh Hashanah"],
      correct: 1,
    }),
    quiz("reading", "What are the weekly Torah portions called?", {
      answers: ["Parashot", "Berachot", "Siddurim", "Piyutim"],
      correct: 1,
    }),
    quiz("siblings", "Who was Moshe’s sister?", {
      answers: ["Leah", "Rivkah", "Rachel", "Miriam"],
      correct: 4,
    }),
  ],
}

export const occasionExamples = [
  [
    "couple-quiz",
    "How Well Do You Know the Couple?",
    "Guess and celebrate together. Replace the bracketed names and details before the event.",
    "family-mixup",
    "Family Mix-Up",
    "family",
    "#fbd567",
    "#30204f",
  ],
  [
    "family-files",
    "The Family Files",
    "A warm family poll with replaceable names, traditions and favourite dishes.",
    "family-mixup",
    "Family Mix-Up",
    "family",
    "#ffd377",
    "#4d244a",
  ],
  [
    "family-generations",
    "Family Through the Generations",
    "Share memories and vote on what should go into your family archive.",
    "family-mixup",
    "Family Mix-Up",
    "family",
    "#eeb269",
    "#4b263f",
  ],
  [
    "birthday-quiz",
    "All About You",
    "A birthday game that is easy to personalize with a name, favourite treats and songs.",
    "neon-arcade",
    "Neon Arcade",
    "picture",
    "#ff9bd2",
    "#2c1a65",
  ],
  [
    "work-quiz",
    "Who’s Who at Work?",
    "A light-hearted staff party game with editable names and inside jokes.",
    "royal-quiz",
    "Royal Quiz",
    "team",
    "#f7d178",
    "#2c2545",
  ],
  [
    "team-challenge",
    "The Ultimate Team Challenge",
    "Solve number, word and logic puzzles together.",
    "sports-arena",
    "Sports Arena",
    "team",
    "#adf9aa",
    "#153664",
  ],
  [
    "number-quest",
    "Number Quest",
    "Maths challenges, mental arithmetic and number puzzles.",
    "number-quest",
    "Number Quest",
    "number-quest",
    "#bcff59",
    "#131a43",
  ],
  [
    "time-travellers",
    "Time Travellers",
    "Explore history through fascinating people, discoveries and events.",
    "time-travellers",
    "Time Travellers",
    "time-travellers",
    "#ffd78d",
    "#392836",
  ],
  [
    "around-the-world",
    "Around the World",
    "Discover countries, cities, landmarks and cultures.",
    "around-the-world",
    "Around the World",
    "around-the-world",
    "#8bf7da",
    "#0e374a",
  ],
  [
    "torah-quiz",
    "Torah and Traditions",
    "Explore the Chumash and Jewish holidays in an eight-question quiz.",
    "school-files",
    "School Files",
    "classroom",
    "#9ae9fd",
    "#162c55",
  ],
] as const
