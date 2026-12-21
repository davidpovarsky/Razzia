import { topics } from "../knowledge.mjs"
const out = {
  en: {
    welcome:
      "Welcome to Tadazz AI technical support. This is an AI-generated voice. For English press 1. לעברית הקישו שתיים.",
    code: "Enter the ten digit support code from your Tadazz account.",
  },
  he: {
    welcome:
      "ברוכים הבאים לתמיכה החכמה של טאדאז. זהו קול שנוצר באמצעות בינה מלאכותית. לעברית הקישו שתיים.",
    code: "הקישו את קוד התמיכה בן עשר הספרות שקיבלתם בחשבון שלכם.",
  },
}
for (const [key, v] of Object.entries(topics)) {
  for (const lang of ["he", "en"]) {
    out[lang][key] = v[lang]
  }
}
console.log(JSON.stringify(out, null, 2))
