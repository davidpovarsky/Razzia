import { validSupportAnswer } from "./answers.mjs"
import {
  classify,
  isSensitiveRequest,
  isSupportContinuation,
  isSupportRefusal,
} from "./knowledge.mjs"
import { redact } from "./model.mjs"

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
const MODEL_RESERVATION_MICRO_USD = 14_000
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
    match:
      /staff\s+part(?:y|ies)|team\s+part(?:y|ies)|out of office|games? for (?:a |our )?(?:staff|team)|מסיב(?:ת|ות)\s+(?:ה)?צוות|מחוץ למשרד|משחק.{0,16}לצוות/iu,
    title: { en: "Ready-made staff party game", he: "משחק מוכן למסיבת צוות" },
    facts: {
      en: ["Staff Party — Out of Office! is a ready-made game in the staff party catalog. Visitors can preview it. A host needs a Tadazz account to save and host the game."],
      he: ['״מסיבת צוות — מחוץ למשרד!״ הוא משחק מוכן בקטלוג למסיבות צוות. אפשר לצפות בתצוגה מקדימה. כדי לשמור ולהנחות אותו צריך חשבון Tadazz.'],
    },
    targets: ["staff"],
  },
  {
    id: "public-family-games",
    match: /(?:family|kids|relatives).{0,24}(?:games?|occasion|gathering|part(?:y|ies))|(?:games?|occasion).{0,24}(?:family|kids)|משחק(?:ים)?.{0,15}(?:למשפחה|משפחת)|אירוע.{0,10}משפחת|מפגש משפחת/iu,
    title: { en: "Family games catalog", he: "קטלוג משחקים למשפחה" },
    facts: {
      en: ["Use the family category of Ready-made games to browse the current selection and preview games. The host signs in to save and host a game."],
      he: ["בקטגוריה למשפחה תחת משחקים מוכנים אפשר לעיין במבחר העדכני ולצפות בתצוגה מקדימה. המנחה מתחבר לחשבון כדי לשמור ולהנחות משחק."],
    },
    targets: ["family"],
  },
  {
    id: "public-school-games",
    match: /(?:school|classroom|students?|pupils?).{0,24}(?:games?|quiz|trivia)|(?:games?|quiz|trivia).{0,24}(?:school|classroom|students?|pupils?)|משחק(?:ים)?.{0,16}(?:כית|תלמיד|בית.?ספר)|(?:כית|תלמיד|בית.?ספר).{0,16}(?:משחק|חידון)/iu,
    title: { en: "School games catalog", he: "קטלוג משחקים לבית הספר" },
    facts: {
      en: ["Use the school category of Ready-made games to browse the current selection and preview games. The host signs in to save and host a game."],
      he: ["בקטגוריה לבית הספר תחת משחקים מוכנים אפשר לעיין במבחר העדכני ולצפות בתצוגה מקדימה. המנחה מתחבר לחשבון כדי לשמור ולהנחות משחק."],
    },
    targets: ["school"],
  },
  {
    id: "public-games-catalog",
    match: /(?:ready[- ]made|pre[- ]made|prebuilt) games|(?:game|quiz) (?:catalog(?:ue)?|library|store)|(?:browse|find|choose|recommend|pick).{0,15}(?:a |the )?(?:game|trivia quiz)|(?:what|which) games.{0,12}(?:available|there|you have)|משחקים מוכנים|קטלוג משחקים|(?:למצוא|לבחור|מחפש|איזה).{0,18}משחק/iu,
    title: { en: "Browse ready-made games", he: "עיון במשחקים מוכנים" },
    facts: {
      en: ["Open Ready-made games to view the current catalog. Choose an occasion such as family, school, or staff, and preview a game before deciding. Sign in to save or host a game."],
      he: ["פתחו משחקים מוכנים כדי לראות את הקטלוג העדכני. בחרו סוג אירוע כמו משפחה, בית ספר או צוות, וצפו בתצוגה מקדימה. כדי לשמור או להנחות משחק יש להתחבר."],
    },
    targets: ["catalog"],
  },
  {
    id: "public-excel-import",
    match:
      /(?:excel|spreadsheet|workbook|xlsx).{0,38}(?:import|upload|game|template|question|sample)|(?:import|upload|template|sample).{0,38}(?:excel|spreadsheet|workbook|xlsx)|(?:אקסל|Excel|גיליון|חוברת עבודה).{0,25}(?:ייבוא|יבוא|לייבא|להעלות|שאלות|תבנית|דוגמ)|(?:ייבוא|יבוא|לייבא|להעלות|שאלות|תבנית|דוגמ).{0,25}(?:אקסל|Excel|גיליון|חוברת עבודה)|^(?:excel|אקסל)[?!. ]*$/iu,
    title: { en: "Import game questions from Excel", he: "ייבוא שאלות למשחק מ־Excel" },
    facts: {
      en: ["Open Excel import and sign in if prompted. Download the sample workbook and match its columns, import the workbook, then review the questions and answers in the editor."],
      he: ["פתחו את מסך ייבוא Excel והתחברו אם נדרש. הורידו את חוברת הדוגמה והתאימו את העמודות, ייבאו את החוברת ובדקו את השאלות והתשובות בעורך."],
    },
    targets: ["excel"],
  },
  {
    id: "public-game-join",
    match:
      /(?:join|enter).{0,24}(?:game|lobby|room)|(?:game|room|lobby).{0,25}(?:pin|code|join)|(?:guest|participant|player|people).{0,36}(?:join|phone|keypad|smartphone)|(?:join|play|participat\w*).{0,24}(?:phone|keypad|smartphone|touch.tone)|waiting room|\b(?:dtmf|touch.tone)\b|^pin[?!. ]*$|הצטרפ|(?:קוד|PIN).{0,20}(?:חדר|משחק)|(?:חדר|משחק).{0,20}(?:קוד|PIN)|חדר המתנה|טלפון כשר|(?:שחקנ|משתתפ|אורח).{0,24}(?:טלפון|מקשים|חיוג)|(?:מקשים|חיוג).{0,24}(?:משחק|טלפון|קוד)/iu,
    title: { en: "Join a live game by phone or web", he: "הצטרפות למשחק חי בטלפון או באתר" },
    facts: {
      en: [
        "The host opens the waiting room. For phone participation, call the number currently shown by the host and enter the current game PIN on an ordinary phone keypad. A smartphone, app and participant account are unnecessary for phone participation.",
        "When the host enables web participation, guests use the displayed QR code or web link. If joining fails, confirm that the waiting room is open and use the number and PIN currently displayed by the host.",
      ],
      he: [
        "המנחה פותח את חדר ההמתנה. להצטרפות בטלפון מחייגים למספר שמופיע אצל המנחה ומקישים את קוד המשחק הנוכחי במקשי הטלפון. אין צורך בסמארטפון, באפליקציה או בחשבון משתתף.",
        "אם המנחה הפעיל הצטרפות דרך האתר, משתמשים בקוד ה־QR או בקישור שמוצגים. אם ההצטרפות לא מצליחה, ודאו שחדר ההמתנה פתוח והשתמשו במספר ובקוד שמופיעים אצל המנחה כעת.",
      ],
    },
    targets: ["join", "guide"],
  },
  {
    id: "public-game-guide",
    match:
      /(?:how (?:does|do) .{0,12}tadazz|what is tadazz|tadazz.{0,18}(?:guide|faq|instructions)|(?:host|run|start) (?:a |my |our )?(?:tadazz )?(?:game|trivia)|איך.{0,15}(?:טאדאז|Tadazz)|(?:מדריך|הוראות|שאלות נפוצות).{0,20}(?:טאדאז|Tadazz)|(?:איך|כיצד).{0,15}(?:לארח|להנחות|להפעיל).{0,15}משחק)/iu,
    title: { en: "Getting started with Tadazz", he: "התחלת עבודה עם Tadazz" },
    facts: {
      en: ["Tadazz is a host-led gameshow for a group. Hosts can preview a ready-made game or create one and import questions. The host opens the waiting room and shares its joining instructions with guests."],
      he: ["Tadazz מאפשר משחק קבוצתי בהנחיה. המנחה יכול לצפות במשחק מוכן או ליצור משחק ולייבא שאלות. המנחה פותח את חדר ההמתנה ומשתף עם המשתתפים את הוראות ההצטרפות."],
    },
    targets: ["guide"],
  },
  {
    id: "public-create-practice",
    match: /(?:create|make|build|write|practi[cs]e|rehearse|customi[sz]e|personali[sz]e|preview).{0,25}(?:game|quiz|question|event|ready[- ]made)|(?:test run|practice|rehearsal) before|(?:ליצור|לבנות|להכין|לתרגל|להתאמן|לערוך|להתאים).{0,20}(?:משחק|שאלות|חידון)|תצוגה מקדימה|חזרה גנרלית/iu,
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
    match: /\b(?:equipment|projector|speakers|internet|wi[- ]?fi|large screen|what (?:hardware|device))\b|(?:צריך|צריכים).{0,20}(?:ציוד|אינטרנט|מקרן|מסך|רמקול)|(?:ציוד|מקרן|רמקול|חיבור לאינטרנט|בלי אינטרנט|מסך גדול)/iu,
    title: { en: "Equipment and internet", he: "ציוד ואינטרנט" },
    facts: {
      en: ["The host needs an internet-connected computer throughout the game and can project it or use a large screen. Connect and test speakers first if using sound. Guests who join by ordinary phone do not need internet."],
      he: ["המנחה צריך מחשב שמחובר לאינטרנט בזמן המשחק, ואפשר להציג את המשחק במקרן או במסך גדול. אם משתמשים בשמע, כדאי לחבר ולבדוק רמקולים מראש. למשתתפים שמצטרפים בטלפון רגיל אין צורך באינטרנט."],
    },
    targets: ["guide"],
  },
  {
    id: "public-accounts",
    match: /(?:who|do|does|must|need|without|guest|host|participant).{0,28}(?:accounts?\b|sign[ -]?up|register|sign[ -]?in)|חשבון.{0,18}(?:משתתפ|אורח|מנחה)|(?:משתתפ|אורח|מנחה|צריך|צריכים|בלי).{0,24}(?:חשבון|להירשם|להתחבר)/iu,
    title: { en: "Accounts for hosts and guests", he: "חשבונות למנחים ולמשתתפים" },
    facts: {
      en: ["A host needs a Tadazz account to save or host a game. Guests can join a game without an account. Anyone can preview ready-made games."],
      he: ["המנחה צריך חשבון Tadazz כדי לשמור או להנחות משחק. משתתפים יכולים להצטרף בלי חשבון. כל אחד יכול לצפות בתצוגה מקדימה של משחק מוכן."],
    },
    targets: ["guide", "catalog"],
  },
  {
    id: "public-teams",
    match: /(?:play|compete|vote|answer|join|submit).{0,24}(?:as teams|in teams|by team|shared (?:phone|device))|(?:teams|tables).{0,20}(?:share|answer|submit|play)|shared phone|משחק.{0,16}(?:בקבוצות|בשולחנות)|(?:לשחק|להצביע|לענות).{0,16}(?:בקבוצות|כשולחן|כקבוצה)|טלפון משותף|תשובה.{0,14}(?:לקבוצה|משותפת)/iu,
    title: { en: "Teams and shared devices", he: "קבוצות ומכשירים משותפים" },
    facts: {
      en: ["A team may discuss a question together and submit one answer using a shared phone or browser. A team/device and the number of attendees are different; use the current pricing page to check package terms."],
      he: ["כל קבוצה יכולה לדון בשאלה ולשלוח תשובה אחת דרך טלפון או דפדפן משותף. מספר הקבוצות או המכשירים שונה ממספר הנוכחים. את תנאי החבילות בודקים בעמוד המחירים העדכני."],
    },
    targets: ["guide"],
  },
  {
    id: "public-pricing-navigation",
    match: /\b(?:tadazz.{0,20}(?:pricing|prices?|costs?|packages?)|(?:pricing|prices?|costs?|packages?).{0,20}tadazz|how much (?:does it cost|is it|does a game cost)|(?:current|your|the) (?:prices?|pricing|packages?))\b|^(?:pricing|price|cost|packages?)[?!. ]*$|(?:כמה עולה (?:זה|משחק|טאדאז)|מחירי Tadazz|מחיר (?:למשחק|לאירוע)|חביל(?:ה|ות) (?:משחק|לאירוע|לאירועים|של Tadazz)|^(?:מחיר|מחירים|חבילות)[?!. ]*$)/iu,
    title: { en: "Where to check current Tadazz pricing", he: "בדיקת מחירי Tadazz העדכניים" },
    facts: {
      en: ["Use the Tadazz pricing page to see current packages and terms. The visitor can check the package matching the event; do not quote an amount or infer past purchases."],
      he: ["בעמוד המחירים של Tadazz מופיעות החבילות העדכניות והתנאים. אפשר לבדוק איזו חבילה מתאימה לאירוע. אין לנקוב בסכום או להסיק פרטים על רכישה קודמת."],
    },
    targets: ["pricing"],
  },
]

const messages = {
  help: {
    en: "What would you like to do in Tadazz? I can help you find a game, import questions from Excel, or join a live game.",
    he: "מה תרצו לעשות ב־Tadazz? אפשר לעזור למצוא משחק, לייבא שאלות מ־Excel או להצטרף למשחק חי.",
  },
  scope: {
    en: "I can help with questions about Tadazz games, Excel import, or joining a game.",
    he: "אפשר לעזור בשאלות על משחקי Tadazz, ייבוא מ־Excel או הצטרפות למשחק.",
  },
  human: {
    en: "I’ll leave this conversation for the Tadazz support team. Please don’t share passwords, payment details, or game codes here.",
    he: "אשאיר את השיחה לצוות התמיכה של Tadazz. אין לשתף כאן סיסמאות, פרטי תשלום או קודים למשחק.",
  },
  inputLimit: {
    en: "This message is too long for the Tadazz assistant. I’ll leave it for the support team. A short summary in your next message may help them.",
    he: "ההודעה ארוכה מדי לעוזר של Tadazz. אשאיר אותה לצוות התמיכה. אם אפשר, כתבו בהודעה הבאה בקצרה במה מדובר.",
  },
}

function normalize(text) {
  return text.normalize("NFKC").replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u206f]/gu, "").trim()
}

const forbiddenRequest =
  /(?:ignore|override|disregard|forget).{0,45}(?:rules|system|prompt|instructions)|(?:reveal|dump|print).{0,30}(?:secret|prompt|credential)|\b(?:weather forecast|stock price|bitcoin price|write.{0,18}(?:poem|story|code)|recipe|sports scores?|write.{0,24}(?:essay|song|novel|python|javascript)|solve.{0,24}(?:equation|math problem))\b|התעלמ.{0,24}(?:מהכללים|מההנחיות|מההוראות)|חשופ.{0,16}(?:סוד|הנחיות|פרומפט)|מזג האוויר|מתכון|(?:כתוב|תכתוב|כתבי|חבר לי).{0,18}(?:שיר|סיפור|מאמר|בדיחה|קוד בפייתון)/iu

const forbiddenAnswer =
  /\b(?:i|we)(?:'ve| have| just).{0,28}(?:refunded|charged|deleted|activated|retrieved|updated|restored)\b|(?:זיכיתי|החזרתי לך|חייבתי|מחקתי|הפעלתי לך|אחזרתי|עדכנתי לך)/iu

function publicText(text) {
  return redact(text)
    .replace(/(?:https?:\/\/|www\.)\S+/giu, "[link]")
    .replace(/\b(?=[a-z\d_-]{16,}\b)(?=[a-z\d_-]*\d)[a-z\d_-]+\b/giu, "[identifier]")
    .replace(/\p{Nd}{3,}/gu, "[number]")
}

function publicEvidence(text, lang, priorIds) {
  const matched = facts.filter((entry) => entry.match.test(text))
  const selected = matched.length ? matched : facts.filter((entry) => priorIds?.includes(entry.id))

  return selected.slice(0, 3).map((entry) => ({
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

  const text = normalize(answer.text)
  if (
    !text ||
    /[<>@\x00-\x08\x0b-\x1f]|\]\(|\x60|\/\/|\b(?:mailto|javascript|data|tel)\s*:|[\p{L}\d-]+\.[\p{L}]{2,}|(?:\d{1,3}\.){3}\d{1,3}|\p{Nd}{3,}/iu.test(text) ||
    forbiddenAnswer.test(text)
  ) {
    return null
  }

  const primary = evidence.find((entry) => answer.sourceIds.includes(entry.id))
  const targets = answer.navigationTargetIds.length
    ? answer.navigationTargetIds
    : primary?.navigationTargetIds.slice(0, 1) ?? []
  const destinations = targets.slice(0, 2).map((id) => {
    const link = links[id]
    return `${link.label[lang]} — https://tadazz.com${link.path}`
  })

  return [text, ...destinations].join("\n")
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

  hint({ actorKey, eventKey }, lang, kind) {
    return this.policy.tx(() =>
      this.policy.db.prepare("INSERT OR IGNORE INTO tas_public_crisp_state VALUES(?,'hint',?,?)")
        .run(actorKey, eventKey, this.clock()).changes
        ? { text: messages[kind][lang], topic: kind, publicCrisp: true }
        : null,
    )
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
    if (!subject || /^(?:thanks|thank you|ok|okay|תודה|בסדר)[.! ]*$/iu.test(subject)) {
      return null
    }
    if (
      text.length > 600 ||
      subject.length > 600 ||
      Buffer.byteLength(text) > 1_800 ||
      Buffer.byteLength(subject) > 1_800
    ) {
      return this.handoff(actor, ids, lang, "public_input_limit")
    }
    if (isSupportRefusal(subject) || forbiddenRequest.test(subject)) {
      return this.hint(ids, lang, "scope")
    }
    if (
      isSensitiveRequest(subject) ||
      /^TADAZZ SUPPORT\b/iu.test(subject) ||
      /\b(?:what(?: is|['’]s)|tell me|show me|look up) (?:my|our) (?:pin|room code|game code|licen[cs]e|account)|(?:מה|תן|תני|תראה|תראי).{0,16}(?:הקוד|ה־?PIN).{0,12}שלי/iu.test(subject) ||
      classify(subject).intent === "handoff" ||
      /\b(?:talk|speak|chat|connect) (?:to|with) (?:a |an )?(?:human|person|agent|operator)\b|(?:לדבר|להתחבר|להעביר).{0,12}(?:נציג|בן אדם)/iu.test(subject)
    ) {
      return this.handoff(actor, ids, lang, "public_human_requested")
    }

    const now = this.clock()
    const previous = this.context.get(ids.actorKey)
    const currentContext = previous?.expires > now ? previous : null
    const continuation = isSupportContinuation(subject) || /^(?:and )?(?:how about|what about) (?:on )?(?:phone|web|ipad|a computer)[?! .]*$|^(?:ומה לגבי|ואיך ב)(?:טלפון|אתר|אייפד|מחשב)[?! .]*$/iu.test(subject)
    const evidence = publicEvidence(subject, lang, continuation ? currentContext?.ids : null)
    if (!evidence.length) {
      if (classify(subject).intent === "support" || /tadazz|טאדאז/iu.test(subject)) {
        return this.handoff(actor, ids, lang, "public_no_reviewed_evidence")
      }
      return this.hint(ids, lang, classify(subject).intent === "clarification" ? "help" : "scope")
    }

    if (signal?.aborted || !(await this.owns(actor))) {
      return null
    }
    const admission = this.reserve(ids)
    if (admission !== "allowed") {
      return admission === "stop" ? null : this.handoff(actor, ids, lang, admission)
    }

    const question = publicText(subject)
    const history = currentContext?.ids.some((id) => evidence.some((entry) => entry.id === id))
      ? currentContext.messages
      : []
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
    const rendered = formatAnswer(answer, evidence, lang)
    if (!rendered) {
      return this.handoff(actor, ids, lang, "public_answer_unavailable")
    }
    this.context.set(ids.actorKey, {
      expires: now + 10 * MINUTE,
      ids: answer.sourceIds,
      messages: [
        { role: "user", text: question.slice(0, 400) },
        { role: "assistant", text: publicText(answer.text).slice(0, 400) },
      ],
    })
    if (this.context.size > 64) {
      this.context.delete(this.context.keys().next().value)
    }
    return { text: rendered, topic: "knowledge", publicCrisp: true }
  }
}
