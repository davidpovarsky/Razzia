import { parseNativeUi } from "./native-ui.mjs"
import { validSupportAnswer } from "./answers.mjs"
import { redact } from "./model.mjs"

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
const MODEL_RESERVATION_MICRO_USD = 30_000
const publicModels = new Set(["gpt-5.4-nano", "gpt-4.1-mini", "gpt-4o-mini"])

// The reservation estimates up to $1/M input and $4/M output tokens.
export const validPublicCrispModel = (model) => publicModels.has(model)

// Public routes and facts verified against the current Tadazz site, 2026-12-19.
// Candidate Studio, commercial-license and diagnostics catalog entries are excluded.
const links = {
  catalog: {
    label: { en: "Ready-made games", he: "משחקים מוכנים" },
    path: "/?view=store",
  },
  family: {
    label: { en: "Family games", he: "משחקים למשפחה" },
    path: "/?view=store&occasion=family",
  },
  school: {
    label: { en: "School games", he: "משחקים לבית הספר" },
    path: "/?view=store&occasion=school",
  },
  staff: {
    label: { en: "Staff party games", he: "משחקים למסיבת צוות" },
    path: "/?view=store&occasion=staff",
  },
  excel: {
    label: { en: "Import an Excel workbook", he: "ייבוא חוברת Excel" },
    path: "/studio/create?import=1",
  },
  create: {
    label: { en: "Create a game", he: "יצירת משחק" },
    path: "/studio/create",
  },
  pricing: {
    label: { en: "Current packages and pricing", he: "חבילות ומחירים עדכניים" },
    path: "/?view=pricing",
  },
  join: {
    label: { en: "Join a game", he: "הצטרפות למשחק" },
    path: "/game",
  },
  guide: {
    label: { en: "Tadazz guide and FAQ", he: "מדריך ושאלות נפוצות" },
    path: "/?view=how&faq=1",
  },
}
const facts = [
  {
    id: "public-staff-party",
    title: { en: "Ready-made staff party game", he: "משחק מוכן למסיבת צוות" },
    facts: {
      en: ["Staff Party — Out of Office! is a ready-made game in the staff party catalog. Visitors can preview it. A host needs a Tadazz account to save and host the game."],
      he: ['״מסיבת צוות — מחוץ למשרד!״ הוא משחק מוכן בקטלוג למסיבות צוות. אפשר לצפות בתצוגה מקדימה. כדי לשמור ולהנחות אותו צריך חשבון Tadazz.'],
    },
    targets: ["staff"],
  },
  {
    id: "public-family-games",
    title: { en: "Family games catalog", he: "קטלוג משחקים למשפחה" },
    facts: {
      en: ["Use the family category of Ready-made games to browse the current selection and preview games. The host signs in to save and host a game."],
      he: ["בקטגוריה למשפחה תחת משחקים מוכנים אפשר לעיין במבחר העדכני ולצפות בתצוגה מקדימה. המנחה מתחבר לחשבון כדי לשמור ולהנחות משחק."],
    },
    targets: ["family"],
  },
  {
    id: "public-school-games",
    title: { en: "School games catalog", he: "קטלוג משחקים לבית הספר" },
    facts: {
      en: ["Use the school category of Ready-made games to browse the current selection and preview games. The host signs in to save and host a game."],
      he: ["בקטגוריה לבית הספר תחת משחקים מוכנים אפשר לעיין במבחר העדכני ולצפות בתצוגה מקדימה. המנחה מתחבר לחשבון כדי לשמור ולהנחות משחק."],
    },
    targets: ["school"],
  },
  {
    id: "public-games-catalog",
    title: { en: "Browse ready-made games", he: "עיון במשחקים מוכנים" },
    facts: {
      en: ["Open Ready-made games to view the current catalog. Choose an occasion such as family, school, or staff, and preview a game before deciding. Sign in to save or host a game."],
      he: ["פתחו משחקים מוכנים כדי לראות את הקטלוג העדכני. בחרו סוג אירוע כמו משפחה, בית ספר או צוות, וצפו בתצוגה מקדימה. כדי לשמור או להנחות משחק יש להתחבר."],
    },
    targets: ["catalog"],
  },
  {
    id: "public-excel-import",
    title: { en: "Import game questions from Excel", he: "ייבוא שאלות למשחק מ־Excel" },
    facts: {
      en: ["Open Excel import and sign in if prompted. Download the sample workbook and match its columns, import the workbook, then review the questions and answers in the editor."],
      he: ["פתחו את מסך ייבוא Excel והתחברו אם נדרש. הורידו את חוברת הדוגמה והתאימו את העמודות, ייבאו את החוברת ובדקו את השאלות והתשובות בעורך."],
    },
    targets: ["excel"],
  },
  {
    id: "public-game-join",
    title: { en: "Join a live game by phone or web", he: "הצטרפות למשחק חי בטלפון או באתר" },
    facts: {
      en: [
        "The host presents questions. During voting choose the corresponding answer on the keypad or the enabled web voting screen. The host opens the waiting room. For phone participation, call the number currently shown by the host and enter the current game PIN on an ordinary phone keypad. A smartphone, app and participant account are unnecessary for phone participation.",
        "When the host enables web participation, guests use the displayed QR code or web link. If joining fails, confirm that the waiting room is open and use the number and PIN currently displayed by the host.",
      ],
      he: [
        "המנחה מציג שאלות. בזמן ההצבעה בוחרים את התשובה המתאימה במקשי הטלפון או במסך ההצבעה באתר אם הופעל. המנחה פותח את חדר ההמתנה. להצטרפות בטלפון מחייגים למספר שמופיע אצל המנחה ומקישים את קוד המשחק הנוכחי במקשי הטלפון. אין צורך בסמארטפון, באפליקציה או בחשבון משתתף.",
        "אם המנחה הפעיל הצטרפות דרך האתר, משתמשים בקוד ה־QR או בקישור שמוצגים. אם ההצטרפות לא מצליחה, ודאו שחדר ההמתנה פתוח והשתמשו במספר ובקוד שמופיעים אצל המנחה כעת.",
      ],
    },
    targets: ["join", "guide"],
  },
  {
    id: "public-game-guide",
    title: { en: "Getting started with Tadazz", he: "התחלת עבודה עם Tadazz" },
    facts: {
      en: ["Tadazz is a host-led gameshow for a group. Hosts can preview a ready-made game or create one and import questions. The host opens the waiting room and shares its joining instructions with guests."],
      he: ["Tadazz מאפשר משחק קבוצתי בהנחיה. המנחה יכול לצפות במשחק מוכן או ליצור משחק ולייבא שאלות. המנחה פותח את חדר ההמתנה ומשתף עם המשתתפים את הוראות ההצטרפות."],
    },
    targets: ["guide"],
  },
  {
    id: "public-create-practice",
    title: { en: "Create, personalize and practice", he: "יצירה, התאמה ותרגול של משחק" },
    facts: {
      en: [
        "Open Create a game to write questions or import an Excel workbook. In a ready-made game the host can personalize questions, answers, names, pictures and design.",
        "Before guests arrive, sign in and preview your game privately to practice. When ready to go live, open the waiting room and share the displayed join instructions.",
      ],
      he: [
        "פתחו יצירת משחק כדי לכתוב שאלות או לייבא חוברת Excel. במשחק מוכן אפשר להתאים את השאלות, התשובות, השמות, התמונות והעיצוב.",
        "לפני שהאורחים מגיעים, התחברו ותרגלו בתצוגה מקדימה פרטית. כשתהיו מוכנים, פתחו את חדר ההמתנה ושתפו את הוראות ההצטרפות שמופיעות בו.",
      ],
    },
    targets: ["create", "guide"],
  },
  {
    id: "public-equipment",
    title: { en: "Equipment and internet", he: "ציוד ואינטרנט" },
    facts: {
      en: ["The host needs an internet-connected computer throughout the game and can project it or use a large screen. Connect and test speakers first if using sound. Guests who join by ordinary phone do not need internet."],
      he: ["המנחה צריך מחשב שמחובר לאינטרנט בזמן המשחק, ואפשר להציג את המשחק במקרן או במסך גדול. אם משתמשים בשמע, כדאי לחבר ולבדוק רמקולים מראש. למשתתפים שמצטרפים בטלפון רגיל אין צורך באינטרנט."],
    },
    targets: ["guide"],
  },
  {
    id: "public-accounts",
    title: { en: "Accounts for hosts and guests", he: "חשבונות למנחים ולמשתתפים" },
    facts: {
      en: ["A host needs a Tadazz account to save or host a game. Guests can join a game without an account. Anyone can preview ready-made games."],
      he: ["המנחה צריך חשבון Tadazz כדי לשמור או להנחות משחק. משתתפים יכולים להצטרף בלי חשבון. כל אחד יכול לצפות בתצוגה מקדימה של משחק מוכן."],
    },
    targets: ["guide", "catalog"],
  },
  {
    id: "public-teams",
    title: { en: "Teams and shared devices", he: "קבוצות ומכשירים משותפים" },
    facts: {
      en: ["A team may discuss a question together and submit one answer using a shared phone or browser. A team/device and the number of attendees are different; use the current pricing page to check package terms."],
      he: ["כל קבוצה יכולה לדון בשאלה ולשלוח תשובה אחת דרך טלפון או דפדפן משותף. מספר הקבוצות או המכשירים שונה ממספר הנוכחים. את תנאי החבילות בודקים בעמוד המחירים העדכני."],
    },
    targets: ["guide"],
  },
  {
    id: "public-pricing-navigation",
    title: { en: "Where to check current Tadazz pricing", he: "בדיקת מחירי Tadazz העדכניים" },
    facts: {
      en: ["Use the Tadazz pricing page to see current packages and terms. The visitor can check the package matching the event; do not quote an amount or infer past purchases."],
      he: ["בעמוד המחירים של Tadazz מופיעות החבילות העדכניות והתנאים. אפשר לבדוק איזו חבילה מתאימה לאירוע. אין לנקוב בסכום או להסיק פרטים על רכישה קודמת."],
    },
    targets: ["pricing"],
  },
]

// Public destinations from game-occasions, MarketingSite and GameCard.
// Keep staff templates separate from published sample games.
const occasions = [
  ["sheva-brachos", "Sheva Brachos", "שבע ברכות", "The Perfect Pair"],
  ["birthday", "Birthdays", "ימי הולדת", "Birthday Spotlight"],
  ["anniversary", "Anniversaries", "ימי נישואין", "Through the Years"],
  ["family-reunion", "Family reunions", "מפגשים משפחתיים", "Family Mix-Up, Through the Years"],
  ["bas-mitzvah", "Bas Mitzvah", "בת מצווה", "The Big 12!"],
  ["general", "General knowledge", "ידע כללי", "The Great Guess-off, Family Mix-Up, The Crown Challenge, The Midnight Case"],
  ["storytelling", "Storytelling", "סיפורים", "Story Builder"],
  ["maths", "Maths", "מתמטיקה", "Number Quest"],
  ["history", "History", "היסטוריה", "Time Travellers"],
  ["geography", "Geography", "גאוגרפיה", "Around the World"],
]
for (const [id, en, he] of occasions) {
  links[id] = { label: { en, he }, path: "/?view=store&occasion=" + id }
}
for (const [id, path, en, he] of [
  ["games", "/studio/games", "My Games", "המשחקים שלי"],
  ["account", "/studio/account", "My account", "החשבון שלי"],
  ["forgot", "/forgot", "Reset password", "איפוס סיסמה"],
  ["login", "/login", "Sign in", "כניסה"],
  ["signup", "/signup", "Sign up", "הרשמה"],
  ["integrations", "/?view=integrations", "Connected services", "שירותים מחוברים"],
  ["support", "/?view=support", "Support", "תמיכה"],
  ["privacy", "/?view=privacy", "Privacy", "פרטיות"],
  ["terms", "/?view=terms", "Terms", "תנאי שימוש"],
  ["refunds", "/?view=refunds", "Refund policy", "מדיניות החזרים"],
]) links[id] = { label: { en, he }, path }

function guide(id, targets, en, he) {
  facts.push({ id, targets, title: { en: id, he: id }, facts: { en: [en], he: [he] } })
}
guide("occasions", ["catalog", ...occasions.map(row => row[0])],
  "Filter by duration, audience or type. " + occasions.map(([id,en,,games]) => en+" ("+id+"): "+games).join("; "),
  "אפשר לסנן לפי משך, קהל וסוג. " + occasions.map(([id,,he,games]) => he+" ("+id+"): "+games).join("; "))
guide("examples", ["family", "school"], "Family: Family Mix-Up, The Great Guess-off, Story Builder. School: School Files, Number Quest, Time Travellers, Around the World.", "משפחה: Family Mix-Up, The Great Guess-off, Story Builder. בתי ספר: School Files, Number Quest, Time Travellers, Around the World.")
guide("library", ["games", "create"], "My Games offers Edit game, Preview for private practice and Host. More actions include rename, duplicate and export to Excel or JSON. Save before Launch. Play rehearses without a live room.", "במסך המשחקים שלי אפשר לערוך, לתרגל בתצוגה מקדימה או להנחות. בפעולות נוספות משנים שם, משכפלים או מייצאים לאקסל או JSON. בעורך שומרים לפני הפעלה חיה. תצוגה מקדימה אינה פותחת חדר חי.")
guide("editor", ["games","create"], "Editor help offers Take a tour and Explain a control. Select a screen type then press +. Drag cards to reorder. Select elements on stage to edit. More offers undo/redo. Quiz: 2–5 text/image answers, mark correct. Poll: no correct answer.", "בהדרכה לעורך בוחרים סיור מודרך או הסבר על רכיב. בוחרים סוג מסך ולוחצים על +. גוררים כרטיסים לסידור ובוחרים רכיב בבמה לעריכה. בתפריט עוד אפשר לבטל או לחזור על פעולה. בחידון מוסיפים 2–5 אפשרויות טקסט או תמונה ומסמנים נכונה. בסקר אין תשובה נכונה.")
guide("media", ["games"], "Media lets you upload images, video and audio. Set the default sound pack in Settings or override per screen. Choose a theme for design. Screens include opening, closing, media, animation, transition, countdown, leaderboard, interim results and answer recap.", "במדיה מעלים תמונות, וידאו ושמע. בוחרים ערכת צלילים בהגדרות או צליל נפרד למסך. בוחרים ערכת עיצוב. סוגי מסך כוללים פתיחה, סיום, מדיה, הנפשה, מעבר, ספירה לאחור, דירוג, תוצאות ביניים וסיכום תשובות.")
guide("import-options", ["excel","games"], "Use a nonempty xlsx workbook up to 5 MiB. In the editor import from Excel or the question library. Where offered, append, insert after selection, or confirm replacement.", "נדרש קובץ xlsx שאינו ריק עד 5 מגה־בייט. בעורך אפשר לייבא מאקסל או מספריית שאלות. בהתאם לאפשרויות מוסיפים בסוף, אחרי הבחירה או מחליפים באישור.")
guide("live-host", ["games","guide"], "On the host screen click the game code for joining details and guest access. Check room lock and invitations. Players lists connected, disconnected and not-yet-joined players. Filter phone/web, search by name or phone if available. Authorized hosts can open the active game on a second computer.", "במסך המנחה לוחצים על קוד המשחק לפרטי הצטרפות וכניסת אורחים. בדקו נעילת חדר והגבלות מוזמנים. בשחקנים מסננים מחוברים, מנותקים, טרם הצטרפו, טלפון או אתר ומחפשים לפי שם או טלפון כשזמין. מנחה מורשה יכול לפתוח משחק פעיל גם ממחשב נוסף.")
guide("timers", ["games"], "Host Settings: voting normally ends when everyone connected has answered. Toggle separately from automatic advance. Confirm a duration for all questions, or change remaining seconds during voting for this question only.", "בהגדרות המנחה אפשר לשנות את ברירת המחדל של סיום ההצבעה כשכל המחוברים ענו. מעבר אוטומטי הוא הגדרה נפרדת. שינוי הזמן לכל השאלות דורש אישור. בזמן הצבעה אפשר לשנות את השניות שנותרו לשאלה זו בלבד.")
guide("profile", ["account","login","signup","forgot","integrations"], "Account shows language, support phone, licenses and capacity. Password reset uses an emailed code entered on the site only. Connected services explains Google and Apple sign-in and ChatGPT and Claude connections.", "בחשבון מוצגים שפה, טלפון לתמיכה, רישיונות וקיבולת. באיפוס סיסמה מזינים באתר בלבד קוד שנשלח בדוא״ל. בשירותים מחוברים מוסברת כניסה בגוגל ובאפל וחיבור ל־ChatGPT ול־Claude.")
guide("policies", ["pricing","support","privacy","terms","refunds"], "Compare participants, validity or monthly billing on Pricing. Link to public support, privacy, terms or refund policy as appropriate. Refer personal cases to staff.", "במחירים משווים מספר משתתפים, תוקף או חיוב חודשי. אפשר להפנות לתמיכה, פרטיות, תנאי שימוש או מדיניות החזרים. מקרים אישיים עוברים לנציג.")

const games = [
  ["great-guessoff","The Great Guess-off","Survey and trivia","סקר וטריוויה","catalogue-previews/great-guessoff.webp"],
  ["family-mixup","Family Mix-Up","Family game","משחק משפחתי","family-mixup/poster-jewish-20261203.webp"],
  ["story","Story Builder","Create a story together","יצירת סיפור משותף","story-20261213/01-opening-cover.png"],
  ["classroom","School Files","Classroom quiz","חידון לכיתה","school-files/poster.png"],
  ["number-quest","Number Quest","Maths","מתמטיקה","number-quest/1.1.0/poster.png"],
  ["time-travellers","Time Travellers","History","היסטוריה","gallery/time-travellers-original.webp"],
  ["around-the-world","Around the World","Geography","גאוגרפיה","gallery/around-the-world-original.png"],
  ["royal-quiz","The Crown Challenge","Trivia and puzzles","טריוויה וחידות","originals/royal-quiz/1.1.0/poster.webp"],
  ["mystery-noir","The Midnight Case","General knowledge","ידע כללי","originals/mystery-noir/1.1.0/poster.webp"],
  ["perfect-pair","The Perfect Pair","Sheva Brachos","שבע ברכות"],
  ["birthday-spotlight","Birthday Spotlight","Birthday","יום הולדת"],
  ["through-the-years","Through the Years","Anniversary or reunion","יום נישואין או מפגש משפחתי"],
  ["the-big-12","The Big 12!","Bas Mitzvah","בת מצווה"],
  ["staff-party","Staff Party — Out of Office!","Customizable staff template","תבנית למסיבת צוות","templates/staff-party/1.0.0/cover-aa2c6b6b.webp"],
]
const previews = new Map()
for (const [game,title,en,he,cover] of games) {
  const id = "show-" + game
  const path = game === "staff-party" ? links.staff.path : "/?view=preview&game=" + game
  const image = "https://tadazz.com/tadazz-show/" + (cover ?? "celebrations/" + game + "/1.1.0/poster.webp")
  links[id] = { label:{en:title,he:title}, path }
  previews.set(id,{title,description:{en,he},image})
}
const showIds = [...previews.keys()]
guide("game-cards", showIds, ...["en","he"].map(lang => showIds.map(id => {
  const item = previews.get(id)
  return id + ": " + item.title + " (" + item.description[lang] + ")"
}).join("; ")))


const messages = {
  scope: {
    en: "I can help with questions about Tadazz games, Excel import, or joining a game.",
    he: "אפשר לעזור בשאלות על משחקי Tadazz, ייבוא מ־Excel או הצטרפות למשחק.",
  },
  human: {
    en: "I’m transferring you to a human agent.",
    he: "אני מעביר אותך לנציג אנושי",
  },
  inputLimit: {
    en: "This message is too long for the assistant. I’m transferring you to a human agent.",
    he: "ההודעה ארוכה מדי לעוזר האוטומטי. אני מעביר אותך לנציג אנושי",
  },
}

function normalize(text) {
  return text.normalize("NFKC").replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u206f]/gu, "").trim()
}

function publicText(text) {
  return redact(text)
    .replace(/(?:https?:\/\/|www\.)\S+/giu, "[link]")
    .replace(/\b(?=[a-z\d_-]{16,}\b)(?=[a-z\d_-]*\d)[a-z\d_-]+\b/giu, "[identifier]")
    .replace(/\p{Nd}{3,}/gu, "[number]")
}

function publicEvidence(lang) {
  return facts.map((entry) => ({
    id: entry.id,
    title: entry.title[lang],
    facts: entry.facts[lang],
    verificationRequired: false,
    navigationTargetIds: entry.targets,
  }))
}

function formatAnswer(answer, evidence, lang) {
  if (!validSupportAnswer(answer, evidence, { publicCrisp: true }) || answer.handoff || answer.verificationRequired) {
    return null
  }

  const text = normalize(answer.text).replaceAll("**", "").trim()
  if (
    !text ||
    /[<>@\x00-\x08\x0b-\x1f]|\]\(|\x60|\/\/|\b(?:mailto|javascript|data|tel)\s*:|[\p{L}\d-]+\.[\p{L}]{2,}|(?:\d{1,3}\.){3}\d{1,3}|\p{Nd}{3,}/iu.test(text)
  ) {
    return null
  }

  const primary = evidence.find((entry) => answer.sourceIds.includes(entry.id))
  // Resolve exact product names in the validated reply against the public
  // catalog, in reading order. This never reads or classifies visitor input.
  const canonical = value => value.toLowerCase().replace(/[‐‑–—]/gu, "-")
  const copy = canonical(text)
  const mentioned = showIds
    .map(id => [id, copy.indexOf(canonical(previews.get(id).title))])
    .filter(([, position]) => position >= 0)
    .sort((a,b) => a[1] - b[1])
    .map(([id]) => id)
  const targets = mentioned.length ? mentioned : answer.navigationTargetIds.length
    ? answer.navigationTargetIds
    : primary?.navigationTargetIds.slice(0, 1) ?? []
  const destinations = targets.slice(0, 2).map((id) => {
    const link = links[id]
    return `[${link.label[lang]}](https://tadazz.com${link.path})`
  })

  const ids = targets.slice(0, 2)
  const title = lang === "he" ? "תמיכת Tadazz" : "Tadazz support"
  // Build the OpenUI card from already validated text and navigation. No
  // second generation, model-authored URLs or executable UI in the chat.
  const children = ["Text(" + JSON.stringify(text) + ")",
    ...ids.map(id => "Navigate(" + JSON.stringify(id) + ")")]
  const openUi = "root = SupportCard(" + JSON.stringify(title) + ", [" + children.join(", ") + "])"
  const card = parseNativeUi(openUi, ids)
  const fallback = [text, ...destinations].join("\n")
  if (!card || !ids.length) return { text: fallback }
  const [body, ...buttons] = card.args[1]
  const rich = { text:fallback, openUi }
  if (buttons.every(node => previews.has(node.args[0]))) {
    return { ...rich, carousel: {
      text: body.args[0],
      targets: buttons.map(({args:[id]}) => {
        const item = previews.get(id)
        const label = id === "show-staff-party" ? links.staff.label[lang] : lang === "he" ? "תצוגה מקדימה" : "Preview"
        return { title:item.title, description:item.description[lang], image:item.image,
          actions:[{ label, url:"https://tadazz.com" + links[id].path }] }
      }),
    }}
  }
  return {
    ...rich,
    picker: {
      text: body.args[0],
      choices: buttons.map(({args: [id]}) => ({
        value: id, label: links[id].label[lang], selected: false,
        action: { type: "link", target: "https://tadazz.com" + links[id].path },
      })),
    },
  }
}

export class PublicCrisp {
  constructor({ policy, store, respond, ownership, clock }) {
    Object.assign(this, { policy, store, respond, ownership, clock })
    this.context = new Map()
    this.nextMaintenance = 0
    policy.tx(() => {
      policy.db.exec(`
        CREATE TABLE IF NOT EXISTS tas_public_crisp_state (
          actor TEXT PRIMARY KEY, kind TEXT NOT NULL, event TEXT NOT NULL, updated INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS tas_public_crisp_state_updated ON tas_public_crisp_state(updated);
        CREATE TABLE IF NOT EXISTS tas_public_crisp_turns (
          actor TEXT NOT NULL, event TEXT NOT NULL, created INTEGER NOT NULL,
          micro_usd INTEGER NOT NULL, settled INTEGER NOT NULL DEFAULT 0,
          PRIMARY KEY(actor,event)
        );
        CREATE INDEX IF NOT EXISTS tas_public_crisp_turns_created ON tas_public_crisp_turns(created);
      `)
      const columns = new Set(
        policy.db.prepare("PRAGMA table_info(tas_public_crisp_turns)").all().map(({ name }) => name),
      )
      if (!columns.has("micro_usd")) {
        policy.db.exec(`ALTER TABLE tas_public_crisp_turns ADD COLUMN micro_usd INTEGER NOT NULL DEFAULT ${MODEL_RESERVATION_MICRO_USD}`)
      }
      if (!columns.has("settled")) {
        policy.db.exec("ALTER TABLE tas_public_crisp_turns ADD COLUMN settled INTEGER NOT NULL DEFAULT 0")
      }
    })
  }

  identity(actor, eventId) {
    return {
      actorKey: this.store.actor("public-crisp", actor),
      eventKey: this.store.actor("public-crisp-event", eventId),
    }
  }

  state(actorKey) {
    return this.policy.db.prepare("SELECT kind,event FROM tas_public_crisp_state WHERE actor=?").get(actorKey)
  }

  markOperator(actor) {
    const { actorKey } = this.identity(actor, "")
    this.context.delete(actorKey)
    this.policy.tx(() =>
      this.policy.db.prepare(
        "INSERT INTO tas_public_crisp_state VALUES(?,'operator','',?) ON CONFLICT(actor) DO UPDATE SET kind='operator',event='',updated=excluded.updated",
      ).run(actorKey, this.clock()),
    )
  }

  async owns(actor) {
    try {
      const status = await this.ownership?.(actor)
      if (status === "human") {
        this.markOperator(actor)
      }
      if (status !== "bot" && status !== "human") {
        this.store.intake("web", actor, "public_ownership_unavailable", { anonymous: true })
      }
      return status === "bot"
    } catch {
      this.store.intake("web", actor, "public_ownership_unavailable", { anonymous: true })
      return false
    }
  }

  async canSend(actor, eventId) {
    const { actorKey, eventKey } = this.identity(actor, eventId)
    const allowed = () => {
      const s = this.state(actorKey)
      return !s || s.kind === "hint" || (s.kind === "handoff" && s.event === eventKey)
    }
    return allowed() && (await this.owns(actor)) && allowed()
  }

  maintain() {
    const now = this.clock()
    if (now < this.nextMaintenance) {
      return
    }
    this.nextMaintenance = now + 5 * MINUTE
    for (const [key, value] of this.context) {
      if (value.expires <= now) {
        this.context.delete(key)
      }
    }
    this.policy.tx(() => {
      this.policy.db.prepare("DELETE FROM tas_public_crisp_turns WHERE created<=?").run(now - DAY)
      this.policy.db.prepare("DELETE FROM tas_public_crisp_state WHERE updated<=?").run(now - 30 * DAY)
    })
  }

  handoff(actor, { actorKey, eventKey }, lang, reason) {
    this.context.delete(actorKey)
    return this.policy.tx(() => {
      const status = this.state(actorKey)?.kind
      if (status && status !== "hint") {
        return null
      }
      this.policy.db.prepare(
        "INSERT INTO tas_public_crisp_state VALUES(?,'handoff',?,?) ON CONFLICT(actor) DO UPDATE SET kind='handoff',event=excluded.event,updated=excluded.updated",
      ).run(actorKey, eventKey, this.clock())
      this.store.intake("web", actor, reason, { anonymous: true })
      const template = reason === "public_input_limit" ? messages.inputLimit : messages.human
      return { text: template[lang], topic: "human", handoff: true, publicCrisp: true }
    })
  }

  reserve({ actorKey, eventKey }) {
    const now = this.clock()
    return this.policy.tx(() => {
      const db = this.policy.db
      const code = this.state(actorKey)?.kind
      if ((code && code !== "hint") || db.prepare("SELECT 1 FROM tas_public_crisp_turns WHERE actor=? AND event=?").get(actorKey, eventKey)) {
        return "stop"
      }

      const actorTurns = db.prepare("SELECT count(*) AS n FROM tas_public_crisp_turns WHERE actor=? AND created>?")
      if (actorTurns.get(actorKey, now - DAY).n >= 12) {
        return "public_session_limit"
      }
      if (actorTurns.get(actorKey, now - MINUTE).n >= 6) {
        return "public_burst_limit"
      }
      // A reservation is charged only to this anonymous actor. The separate
      // paid-channel spend ceiling does not admit or deny public visitors.
      db.prepare("INSERT INTO tas_public_crisp_turns(actor,event,created,micro_usd) VALUES(?,?,?,?)")
        .run(actorKey, eventKey, now, MODEL_RESERVATION_MICRO_USD)
      return "allowed"
    })
  }

  settle({ actorKey, eventKey }, actualMicroUsd) {
    if (!Number.isSafeInteger(actualMicroUsd) || actualMicroUsd <= 0) {
      return
    }
    this.policy.tx(() =>
      this.policy.db.prepare(
        "UPDATE tas_public_crisp_turns SET micro_usd=?,settled=1 WHERE actor=? AND event=? AND settled=0",
      ).run(actualMicroUsd, actorKey, eventKey),
    )
  }

  async handle({ actor, eventId, text, lang, signal, kind }) {
    const ids = this.identity(actor, eventId)
    const state = this.state(ids.actorKey)?.kind
    if (state && state !== "hint") {
      return null
    }

    if (kind === "unsupported") {
      return this.handoff(actor, ids, lang, "public_attachment")
    }
    const subject = normalize(text)
    if (!subject) return null
    if (
      text.length > 600 ||
      subject.length > 600 ||
      Buffer.byteLength(text) > 1_800 ||
      Buffer.byteLength(subject) > 1_800
    ) {
      return this.handoff(actor, ids, lang, "public_input_limit")
    }
    const now = this.clock()
    const previous = this.context.get(ids.actorKey)
    const evidence = publicEvidence(lang)
    if (signal?.aborted || !(await this.owns(actor))) {
      return null
    }
    const admission = this.reserve(ids)
    if (admission !== "allowed") {
      return admission === "stop" ? null : this.handoff(actor, ids, lang, admission)
    }

    const question = publicText(subject)
    const history = previous?.expires > now ? previous.messages : []
    let answer = null
    try {
      answer = await this.respond?.(question, {
        evidence,
        lang,
        history,
        signal,
        publicCrisp: true,
        maxCostMicroUsd: MODEL_RESERVATION_MICRO_USD,
        onUsage: (actualMicroUsd) => this.settle(ids, actualMicroUsd),
      })
    } catch {
      // An uncertain provider charge keeps its reservation.
    }

    const after = this.state(ids.actorKey)?.kind
    if (after === "operator" || after === "handoff" || signal?.aborted) {
      return null
    }
    if (answer?.outOfScope === true) {
      return { text: messages.scope[lang], topic: "scope", publicCrisp: true }
    }
    const rendered = formatAnswer(answer, evidence, lang)
    if (!rendered) {
      return this.handoff(actor, ids, lang, "public_answer_unavailable")
    }
    this.context.set(ids.actorKey, {
      expires: now + 10 * MINUTE,

      messages: [
        { role: "user", text: question.slice(0, 400) },
        { role: "assistant", text: publicText(answer.text).slice(0, 400) },
      ],
    })
    if (this.context.size > 64) {
      this.context.delete(this.context.keys().next().value)
    }
    return { ...rendered, topic: "knowledge", publicCrisp: true }
  }
}
