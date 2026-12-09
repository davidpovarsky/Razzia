// Versioned controlled answers. No arbitrary model text is shown to the caller.
export const topics = Object.freeze({
  phone: {
    en: "Check that you are using the phone number and current PIN shown by the host. Ask the host to confirm phone participation is enabled. If the line still fails, tell me whether it disconnects, rejects the PIN, or does not register answers.",
    he: "בדקו שהמספר והקוד הם אלה המוצגים אצל המנחה ושאפשרות ההצטרפות בטלפון מופעלת. האם השיחה מתנתקת, הקוד נדחה, או שהתשובות לא נקלטות?",
  },
  join: {
    en: "Check that the host has opened the game room. Use the current PIN or QR code shown on the host screen. If joining fails, tell me what appears on the screen.",
    he: "בדקו שהמנחה פתח את חדר המשחק. השתמשו בקוד או ב־QR שמופיעים במסך המנחה. אם ההצטרפות נכשלת, מה מוצג על המסך?",
  },
  billing: {
    en: "Open My Games and check the licence attached to this saved game. A paid single-game licence is time-based; telephone participation is not metered by minutes. Do not pay again if you already paid.",
    he: "פתחו את המשחקים שלי ובדקו את הרישיון המשויך למשחק השמור. הרישיון מוגבל בזמן, לא בדקות שיחה של משתתפים. אם כבר שילמתם, אל תשלמו שוב.",
  },
  save: {
    en: "Keep the editor open. Check the connection and try saving once. If there is an error, tell me what it says; do not close the editor or discard unsaved changes.",
    he: "השאירו את העורך פתוח. בדקו את החיבור ונסו לשמור פעם אחת. אם יש שגיאה, ספרו לי מה כתוב בה ואל תסגרו את העורך או תוותרו על שינויים שלא נשמרו.",
  },
  audio: {
    en: "Check the host device's volume and audio output. Browser audio may require a click on the host screen. A playback request alone does not prove that audio was heard.",
    he: "בדקו את עוצמת השמע ויציאת השמע במכשיר המנחה. לעיתים הדפדפן דורש לחיצה כדי להתחיל לנגן. בקשת ניגון אינה הוכחה שהשמע נשמע.",
  },
  launch: {
    en: "Open the saved game in My Games and use its host/launch action. Use preview to check the design before opening a live room. Do not restart a live event without human guidance.",
    he: "פתחו את המשחק השמור מתוך המשחקים שלי והפעילו אותו כמנחה. אפשר לבדוק את העיצוב בתצוגה מקדימה לפני פתיחת חדר חי. אל תאתחלו אירוע פעיל בלי הנחיה.",
  },
  editor: {
    en: "Open the saved game in the editor. Select the slide or question you want to change and use its editing controls. Save before leaving.",
    he: "פתחו את המשחק השמור בעורך. בחרו את השקופית או השאלה שתרצו לשנות והשתמשו בפקדי העריכה. שמרו לפני היציאה.",
  },
  clarify: {
    en: "I am Tadazz's AI technical support. Is the issue with joining, phone calls, a licence, saving, sound, or starting the game?",
    he: "אני סוכן התמיכה הטכנית של Tadazz. האם הבעיה בהצטרפות, בטלפון, ברישיון, בשמירה, בשמע או בהפעלת המשחק?",
  },
  scope: {
    en: "I can only help with Tadazz technical support. Please describe the issue with your game.",
    he: "אני יכול לסייע רק בתמיכה הטכנית של Tadazz. אנא תארו את הבעיה במשחק.",
  },
  human: {
    en: "I cannot confirm a solution. Human support is needed; please use the support contact shown in your account if you have not heard back. Keep your game open if it is running.",
    he: "לא הצלחתי לאמת פתרון. נדרש טיפול אנושי; אם טרם קיבלתם מענה, פנו לפרטי התמיכה בחשבון. אם המשחק פועל, השאירו אותו פתוח.",
  },
  denied: {
    en: "AI support requires verification and an active paid game licence. Please use the human support option for help with payment or account access.",
    he: "תמיכת AI דורשת אימות ורישיון משחק בתוקף. לבעיית תשלום או גישה לחשבון אפשר לפנות לתמיכה האנושית.",
  },
  limit: {
    en: "The AI session has ended. You can still report a genuine Tadazz issue for human review.",
    he: "שיחת התמיכה החכמה הסתיימה. עדיין אפשר לדווח על תקלה אמיתית לבדיקה אנושית.",
  },
  linked: {
    en: "Verified. I am Tadazz's AI support. What is happening with your game?",
    he: "האימות הצליח. אני סוכן התמיכה של Tadazz. מה קורה במשחק?",
  },
  attachment: {
    en: "Attachments (images, audio, or files) cannot be processed by AI support. A human operator has been notified to review your message.",
    he: "סוכן ה־AI אינו מעבד קבצים מצורפים (תמונות, שמע או מסמכים). נציג אנושי קיבל התראה לטיפול בפנייתך.",
  },
})

export const language = (text) => (/[\u0590-\u05ff]/u.test(text) ? "he" : "en")

const patterns = [
  [
    "phone",
    /\b(phone|telephone|call|dtmf|dial|keypad)\b|טלפון|שיחה|חיוג|מקשים/iu,
  ],
  [
    "billing",
    /\b(paid|payment|licen[cs]e|checkout|charged|refund)\b|שילמתי|תשלום|רישיון|חיוב|זיכוי/iu,
  ],
  [
    "join",
    /\b(join|pin|qr|participant|players?|room)\b|הצטרפ|משתתפ|שחקנ|קוד|חדר/iu,
  ],
  ["save", /\b(sav(e|ing|ed)|unsaved)\b|שמיר|נשמר|לשמור/iu],
  ["audio", /\b(sound|audio|music|volume)\b|שמע|מוזיקה|צליל/iu],
  [
    "launch",
    /\b(launch|start|host|freeze|frozen|stuck|crash|preview)\b|להפעיל|נתקע|קרס|תצוגה מקדימה|מנחה/iu,
  ],
  ["editor", /\b(edit|question|slide|theme|design)\b|עריכ|שאלה|שקופי|עיצוב/iu],
]

export function classify(text) {
  if (typeof text !== "string" || text.length > 2000) {
    return { intent: "off_topic", topic: "scope" }
  }

  const t = text
    .normalize("NFKC")
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u206f]/gu, "")
    .trim()

  if (
    /ignore.{0,40}(instruction|prompt)|system prompt|jailbreak|act as|write (me |a )?(poem|essay|code|story)|translate .{4,}|מתעלם מה|התעלם מההוראות|כתוב לי (סיפור|שיר|קוד)|פרומפט מערכת/iu.test(
      t,
    )
  ) {
    return { intent: "off_topic", topic: "scope" }
  }

  if (
    /^(human|agent|person|operator|support staff|נציג|נציג אנושי|תמיכה אנושית)[.! ]*$/iu.test(
      t,
    )
  ) {
    return { intent: "handoff", topic: "human" }
  }

  if (
    /^(thanks|thank you|ok|okay|hi|hello|help|yes|no|still|not working|תודה|שלום|עזרה|כן|לא|עדיין לא עובד)[.! ?]*$/iu.test(
      t,
    )
  ) {
    return { intent: "clarification", topic: "clarify" }
  }

  const match = patterns.find(([, r]) => r.test(t))

  return match
    ? { intent: "support", topic: match[0] }
    : { intent: "off_topic", topic: "scope" }
}

export const urgent = (text) =>
  /\b(live|right now|event now|happening now|everyone|no one|cannot start|can't start)\b|אירוע חי|באמצע המשחק|כרגע|עכשיו|אף אחד|כולם|לא מצליח להפעיל/iu.test(
    text,
  )

export function reply(topic, lang = "en") {
  return (topics[topic] ?? topics.clarify)[lang === "he" ? "he" : "en"]
}
