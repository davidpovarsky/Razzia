/**
 * Shared semantic destinations for product help and the support assistant.
 * These are navigation only, not commands. Release registration and the
 * server-owned account/game scope decide which destinations may be returned.
 */
export type SupportNavigationScope =
  "public" | "authenticated" | "owner" | "game"

export interface SupportNavigationTarget {
  id: string
  title: { en: string; he: string }
  href: string
  scope: SupportNavigationScope
  kind: "page" | "tab" | "control" | "panel" | "dialog"
  mode: "route" | "bridge"
}

const entries: readonly SupportNavigationTarget[] = [
  {
    id: "public.home",
    title: {
      en: "Home",
      he: "דף הבית",
    },
    href: "/",
    scope: "public",
    kind: "page",
    mode: "route",
  },
  {
    id: "public.catalogue",
    title: {
      en: "Ready-made games",
      he: "משחקים מוכנים",
    },
    href: "/?view=store",
    scope: "public",
    kind: "page",
    mode: "route",
  },
  {
    id: "public.pricing",
    title: {
      en: "Pricing",
      he: "מחירים",
    },
    href: "/?view=pricing",
    scope: "public",
    kind: "page",
    mode: "route",
  },
  {
    id: "public.how",
    title: {
      en: "How it works",
      he: "איך זה עובד",
    },
    href: "/?view=how",
    scope: "public",
    kind: "page",
    mode: "route",
  },
  {
    id: "public.faq",
    title: {
      en: "Frequently asked questions",
      he: "שאלות נפוצות",
    },
    href: "/?view=how&faq=1",
    scope: "public",
    kind: "page",
    mode: "route",
  },
  {
    id: "public.support",
    title: {
      en: "Support",
      he: "תמיכה",
    },
    href: "/?view=support",
    scope: "public",
    kind: "page",
    mode: "route",
  },
  {
    id: "public.integrations",
    title: {
      en: "Connected services",
      he: "שירותים מחוברים",
    },
    href: "/?view=integrations",
    scope: "public",
    kind: "page",
    mode: "route",
  },
  {
    id: "public.join",
    title: {
      en: "Join a game",
      he: "הצטרפות למשחק",
    },
    href: "/game",
    scope: "public",
    kind: "page",
    mode: "route",
  },
  {
    id: "public.login",
    title: {
      en: "Log in",
      he: "התחברות",
    },
    href: "/login",
    scope: "public",
    kind: "page",
    mode: "route",
  },
  {
    id: "public.signup",
    title: {
      en: "Sign up",
      he: "הרשמה",
    },
    href: "/signup",
    scope: "public",
    kind: "page",
    mode: "route",
  },
  {
    id: "studio.dashboard",
    title: {
      en: "Dashboard",
      he: "לוח בקרה",
    },
    href: "/studio",
    scope: "authenticated",
    kind: "page",
    mode: "route",
  },
  {
    id: "studio.games",
    title: {
      en: "My Games",
      he: "המשחקים שלי",
    },
    href: "/studio/games",
    scope: "authenticated",
    kind: "page",
    mode: "route",
  },
  {
    id: "studio.themes",
    title: {
      en: "Game themes",
      he: "עיצובי משחקים",
    },
    href: "/studio/themes",
    scope: "authenticated",
    kind: "page",
    mode: "route",
  },
  {
    id: "studio.explore",
    title: {
      en: "Ready-made games",
      he: "משחקים מוכנים",
    },
    href: "/studio/explore",
    scope: "authenticated",
    kind: "page",
    mode: "route",
  },
  {
    id: "studio.events",
    title: {
      en: "Past events",
      he: "אירועים קודמים",
    },
    href: "/studio/events",
    scope: "authenticated",
    kind: "page",
    mode: "route",
  },
  {
    id: "studio.clients",
    title: {
      en: "Client accounts",
      he: "חשבונות לקוחות",
    },
    href: "/studio/clients",
    scope: "owner",
    kind: "page",
    mode: "route",
  },
  {
    id: "studio.account",
    title: {
      en: "Account & licences",
      he: "חשבון ורישיונות",
    },
    href: "/studio/account",
    scope: "authenticated",
    kind: "page",
    mode: "route",
  },
  {
    id: "studio.activity",
    title: {
      en: "Activity Intelligence",
      he: "מעקב פעילות",
    },
    href: "/studio/activity",
    scope: "owner",
    kind: "page",
    mode: "route",
  },
  {
    id: "studio.create",
    title: {
      en: "Create a game",
      he: "יצירת משחק",
    },
    href: "/studio/create",
    scope: "authenticated",
    kind: "page",
    mode: "route",
  },
  {
    id: "studio.import",
    title: {
      en: "Import a spreadsheet",
      he: "ייבוא אקסל",
    },
    href: "/studio/create?import=1",
    scope: "authenticated",
    kind: "page",
    mode: "route",
  },
  {
    id: "studio.prepare",
    title: {
      en: "Prepare show",
      he: "הכנת משחק",
    },
    href: "/studio/prepare",
    scope: "authenticated",
    kind: "page",
    mode: "route",
  },
  {
    id: "editor.game",
    title: {
      en: "Edit game",
      he: "עריכת משחק",
    },
    href: "/manager/quizz/{gameId}",
    scope: "game",
    kind: "page",
    mode: "route",
  },
  {
    id: "studio.prepare-game",
    title: {
      en: "Prepare saved game",
      he: "הכנת המשחק השמור",
    },
    href: "/studio/prepare?quiz={gameId}",
    scope: "game",
    kind: "page",
    mode: "route",
  },
  {
    id: "editor.participants-tab",
    title: {
      en: "Participants tab",
      he: "לשונית משתתפים",
    },
    href: "/manager/quizz/{gameId}#participants",
    scope: "game",
    kind: "tab",
    mode: "route",
  },
  {
    id: "editor.design-tab",
    title: {
      en: "Design tab",
      he: "לשונית עיצוב",
    },
    href: "/manager/quizz/{gameId}#themes",
    scope: "game",
    kind: "tab",
    mode: "route",
  },
  {
    id: "editor.title",
    title: {
      en: "Game title",
      he: "שם המשחק",
    },
    href: "/manager/quizz/{gameId}#tdz=editor.title",
    scope: "game",
    kind: "control",
    mode: "bridge",
  },
  {
    id: "editor.timeline",
    title: {
      en: "Your screen sequence",
      he: "סדר המסכים",
    },
    href: "/manager/quizz/{gameId}#tdz=editor.timeline",
    scope: "game",
    kind: "control",
    mode: "bridge",
  },
  {
    id: "editor.add",
    title: {
      en: "Add a screen",
      he: "הוספת מסך",
    },
    href: "/manager/quizz/{gameId}#tdz=editor.add",
    scope: "game",
    kind: "control",
    mode: "bridge",
  },
  {
    id: "editor.canvas",
    title: {
      en: "Live stage",
      he: "הבמה החיה",
    },
    href: "/manager/quizz/{gameId}#tdz=editor.canvas",
    scope: "game",
    kind: "control",
    mode: "bridge",
  },
  {
    id: "editor.question",
    title: {
      en: "Screen content",
      he: "תוכן המסך",
    },
    href: "/manager/quizz/{gameId}#tdz=editor.question",
    scope: "game",
    kind: "control",
    mode: "bridge",
  },
  {
    id: "editor.answers",
    title: {
      en: "Answers",
      he: "תשובות",
    },
    href: "/manager/quizz/{gameId}#tdz=editor.answers",
    scope: "game",
    kind: "control",
    mode: "bridge",
  },
  {
    id: "editor.timer",
    title: {
      en: "Timing",
      he: "תזמון",
    },
    href: "/manager/quizz/{gameId}#tdz=editor.timer",
    scope: "game",
    kind: "control",
    mode: "bridge",
  },
  {
    id: "editor.media",
    title: {
      en: "Images, video and audio",
      he: "תמונות, וידאו ואודיו",
    },
    href: "/manager/quizz/{gameId}#tdz=editor.media",
    scope: "game",
    kind: "control",
    mode: "bridge",
  },
  {
    id: "editor.appearance",
    title: {
      en: "Element appearance",
      he: "עיצוב רכיב",
    },
    href: "/manager/quizz/{gameId}#tdz=editor.appearance",
    scope: "game",
    kind: "control",
    mode: "bridge",
  },
  {
    id: "editor.layers",
    title: {
      en: "Screen elements",
      he: "רכיבי המסך",
    },
    href: "/manager/quizz/{gameId}#tdz=editor.layers",
    scope: "game",
    kind: "control",
    mode: "bridge",
  },
  {
    id: "editor.design",
    title: {
      en: "Game design",
      he: "עיצוב המשחק",
    },
    href: "/manager/quizz/{gameId}#tdz=editor.design",
    scope: "game",
    kind: "control",
    mode: "bridge",
  },
  {
    id: "editor.audio",
    title: {
      en: "Sound",
      he: "סאונד",
    },
    href: "/manager/quizz/{gameId}#tdz=editor.audio",
    scope: "game",
    kind: "control",
    mode: "bridge",
  },
  {
    id: "editor.settings",
    title: {
      en: "Game settings",
      he: "הגדרות המשחק",
    },
    href: "/manager/quizz/{gameId}#tdz=editor.settings",
    scope: "game",
    kind: "control",
    mode: "bridge",
  },
  {
    id: "editor.participants",
    title: {
      en: "Participants",
      he: "משתתפים",
    },
    href: "/manager/quizz/{gameId}#tdz=editor.participants",
    scope: "game",
    kind: "control",
    mode: "bridge",
  },
  {
    id: "editor.save",
    title: {
      en: "Save",
      he: "שמירה",
    },
    href: "/manager/quizz/{gameId}#tdz=editor.save",
    scope: "game",
    kind: "control",
    mode: "bridge",
  },
  {
    id: "editor.preview",
    title: {
      en: "Play a preview",
      he: "ניגון תצוגה מקדימה",
    },
    href: "/manager/quizz/{gameId}#tdz=editor.preview",
    scope: "game",
    kind: "control",
    mode: "bridge",
  },
  {
    id: "editor.launch",
    title: {
      en: "Prepare a live show",
      he: "הכנת מופע חי",
    },
    href: "/manager/quizz/{gameId}#tdz=editor.launch",
    scope: "game",
    kind: "control",
    mode: "bridge",
  },
  {
    id: "editor.history",
    title: {
      en: "Undo and redo",
      he: "ביטול וביצוע מחדש",
    },
    href: "/manager/quizz/{gameId}#tdz=editor.history",
    scope: "game",
    kind: "control",
    mode: "bridge",
  },
  {
    id: "editor.preview-tab",
    title: {
      en: "Play preview",
      he: "תצוגה מקדימה",
    },
    href: "/manager/quizz/{gameId}#tdz=editor.preview-tab",
    scope: "game",
    kind: "tab",
    mode: "bridge",
  },
  {
    id: "editor.launch-tab",
    title: {
      en: "Launch preparation",
      he: "הכנת הפעלה",
    },
    href: "/manager/quizz/{gameId}#tdz=editor.launch-tab",
    scope: "game",
    kind: "tab",
    mode: "bridge",
  },
  {
    id: "editor.settings-tab",
    title: {
      en: "Game settings",
      he: "הגדרות המשחק",
    },
    href: "/manager/quizz/{gameId}#tdz=editor.settings-tab",
    scope: "game",
    kind: "tab",
    mode: "bridge",
  },
  {
    id: "editor.import-dialog",
    title: {
      en: "Excel import control",
      he: "כפתור ייבוא אקסל",
    },
    href: "/manager/quizz/{gameId}#tdz=editor.import-dialog",
    scope: "game",
    kind: "control",
    mode: "bridge",
  },
  {
    id: "editor.sound-pack",
    title: {
      en: "Sound pack settings",
      he: "חבילת צלילים",
    },
    href: "/manager/quizz/{gameId}#tdz=editor.sound-pack",
    scope: "game",
    kind: "panel",
    mode: "bridge",
  },
  {
    id: "editor.theme-settings",
    title: {
      en: "Theme settings",
      he: "הגדרות עיצוב",
    },
    href: "/manager/quizz/{gameId}#tdz=editor.theme-settings",
    scope: "game",
    kind: "panel",
    mode: "bridge",
  },
  {
    id: "editor.element-inspector",
    title: {
      en: "Element inspector",
      he: "עיצוב רכיב",
    },
    href: "/manager/quizz/{gameId}#tdz=editor.element-inspector",
    scope: "game",
    kind: "panel",
    mode: "bridge",
  },
  {
    id: "editor.timeline-panel",
    title: {
      en: "Timeline panel",
      he: "רצף מסכים",
    },
    href: "/manager/quizz/{gameId}#tdz=editor.timeline-panel",
    scope: "game",
    kind: "panel",
    mode: "bridge",
  },
  {
    id: "editor.shuffle-dialog",
    title: {
      en: "Shuffle questions control",
      he: "כפתור ערבוב שאלות",
    },
    href: "/manager/quizz/{gameId}#tdz=editor.shuffle-dialog",
    scope: "game",
    kind: "control",
    mode: "bridge",
  },
  {
    id: "editor.question-library",
    title: {
      en: "Question library",
      he: "ספריית שאלות",
    },
    href: "/manager/quizz/{gameId}#tdz=editor.question-library",
    scope: "game",
    kind: "dialog",
    mode: "bridge",
  },
]

export const SUPPORT_NAVIGATION_TARGETS = Object.freeze(
  entries.map((entry) =>
    Object.freeze({ ...entry, title: Object.freeze({ ...entry.title }) }),
  ),
)

const byId = new Map(SUPPORT_NAVIGATION_TARGETS.map((t) => [t.id, t]))

export interface SupportNavigationContext {
  enabled: boolean
  authenticated: boolean
  owner: boolean
  gameId?: string
  bridgeTargets: ReadonlySet<string>
}

export const safeSupportGameId = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/u.test(value)

export function permittedSupportNavigation(
  target: SupportNavigationTarget,
  context: SupportNavigationContext,
) {
  return (
    context.enabled &&
    (target.scope === "public" || context.authenticated) &&
    (target.scope !== "owner" || context.owner) &&
    (target.scope !== "game" || safeSupportGameId(context.gameId)) &&
    (target.mode !== "bridge" || context.bridgeTargets.has(target.id))
  )
}

const localeOf = (locale: unknown) => (locale === "he" ? "he" : "en")

export function listSupportNavigation(
  context: SupportNavigationContext,
  locale: unknown,
) {
  return SUPPORT_NAVIGATION_TARGETS.filter((t) =>
    permittedSupportNavigation(t, context),
  ).map((t) => ({
    id: t.id,
    title: t.title[localeOf(locale)],
    kind: t.kind,
    mode: t.mode,
  }))
}

export function resolveSupportNavigation(
  targetId: unknown,
  context: SupportNavigationContext,
  locale: unknown,
) {
  if (typeof targetId !== "string") {
    return null
  }

  const t = byId.get(targetId)

  if (!t || !permittedSupportNavigation(t, context)) {
    return null
  }

  let href = t.href

  if (t.scope === "game") {
    const gameId = context.gameId

    if (!safeSupportGameId(gameId)) {
      return null
    }

    href = t.href.replace("{gameId}", encodeURIComponent(gameId))
  }

  return {
    targetId: t.id,
    title: t.title[localeOf(locale)],
    kind: t.kind,
    mode: t.mode,
    href,
    url: `https://tadazz.com${href}`,
  }
}

export function supportEditorTargetFromHash(hash: string) {
  const value = hash.startsWith("#") ? hash.slice(1) : hash

  if (!value.startsWith("tdz=")) {
    return null
  }

  const target = byId.get(value.slice(4))

  return target?.mode === "bridge" && target.scope === "game" ? target.id : null
}
