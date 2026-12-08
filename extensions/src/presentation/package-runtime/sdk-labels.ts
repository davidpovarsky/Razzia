import {
  normalizePresentationLocale,
  type PresentationLocaleId,
} from "../../core/presentation-language"
import {
  PRESENTATION_COPY_KEYS,
  type PresentationCopyKey,
  type PresentationCopy,
} from "../../core/presentation-copy"
import type { RuntimeSnapshot } from "../../core/packages/protocol"
import enGame from "../../../../packages/web/src/locales/en/game.json"
import { result as enResult } from "../../../../packages/web/src/locales/en/manager.json"
import {
  roster as enRoster,
  tadazzShow as enShow,
  interludes as enInterludes,
} from "../../locales/en/extensions.json"
import heGame from "../../../../packages/web/src/locales/he/game.json"
import { result as heResult } from "../../../../packages/web/src/locales/he/manager.json"
import {
  roster as heRoster,
  tadazzShow as heShow,
  interludes as heInterludes,
} from "../../locales/he/extensions.json"
import deGame from "../../../../packages/web/src/locales/de/game.json"
import { result as deResult } from "../../../../packages/web/src/locales/de/manager.json"
import {
  roster as deRoster,
  tadazzShow as deShow,
  interludes as deInterludes,
} from "../../locales/de/extensions.json"
import esGame from "../../../../packages/web/src/locales/es/game.json"
import { result as esResult } from "../../../../packages/web/src/locales/es/manager.json"
import {
  roster as esRoster,
  tadazzShow as esShow,
  interludes as esInterludes,
} from "../../locales/es/extensions.json"
import frGame from "../../../../packages/web/src/locales/fr/game.json"
import { result as frResult } from "../../../../packages/web/src/locales/fr/manager.json"
import {
  roster as frRoster,
  tadazzShow as frShow,
  interludes as frInterludes,
} from "../../locales/fr/extensions.json"
import itGame from "../../../../packages/web/src/locales/it/game.json"
import { result as itResult } from "../../../../packages/web/src/locales/it/manager.json"
import {
  roster as itRoster,
  tadazzShow as itShow,
  interludes as itInterludes,
} from "../../locales/it/extensions.json"
import jaGame from "../../../../packages/web/src/locales/ja/game.json"
import { result as jaResult } from "../../../../packages/web/src/locales/ja/manager.json"
import {
  roster as jaRoster,
  tadazzShow as jaShow,
  interludes as jaInterludes,
} from "../../locales/ja/extensions.json"
import trGame from "../../../../packages/web/src/locales/tr/game.json"
import { result as trResult } from "../../../../packages/web/src/locales/tr/manager.json"
import {
  roster as trRoster,
  tadazzShow as trShow,
  interludes as trInterludes,
} from "../../locales/tr/extensions.json"
import viGame from "../../../../packages/web/src/locales/vi/game.json"
import { result as viResult } from "../../../../packages/web/src/locales/vi/manager.json"
import {
  roster as viRoster,
  tadazzShow as viShow,
  interludes as viInterludes,
} from "../../locales/vi/extensions.json"

interface NativeLabels {
  game: unknown
  result: unknown
  roster: unknown
  show: unknown
  interludes: unknown
}

const resources: Record<PresentationLocaleId, NativeLabels> = {
  en: {
    game: enGame,
    result: enResult,
    roster: enRoster,
    show: enShow,
    interludes: enInterludes,
  },
  he: {
    game: heGame,
    result: heResult,
    roster: heRoster,
    show: heShow,
    interludes: heInterludes,
  },
  de: {
    game: deGame,
    result: deResult,
    roster: deRoster,
    show: deShow,
    interludes: deInterludes,
  },
  es: {
    game: esGame,
    result: esResult,
    roster: esRoster,
    show: esShow,
    interludes: esInterludes,
  },
  fr: {
    game: frGame,
    result: frResult,
    roster: frRoster,
    show: frShow,
    interludes: frInterludes,
  },
  it: {
    game: itGame,
    result: itResult,
    roster: itRoster,
    show: itShow,
    interludes: itInterludes,
  },
  ja: {
    game: jaGame,
    result: jaResult,
    roster: jaRoster,
    show: jaShow,
    interludes: jaInterludes,
  },
  tr: {
    game: trGame,
    result: trResult,
    roster: trRoster,
    show: trShow,
    interludes: trInterludes,
  },
  vi: {
    game: viGame,
    result: viResult,
    roster: viRoster,
    show: viShow,
    interludes: viInterludes,
  },
}

function valueAt(value: unknown, path: readonly string[]): string | undefined {
  let current = value
  for (const key of path) {
    if (
      !current ||
      typeof current !== "object" ||
      !Object.hasOwn(current, key)
    ) {
      return undefined
    }

    current = (current as Record<string, unknown>)[key]
  }

  return typeof current === "string" ? current : undefined
}

function localeFormatters(locale: string) {
  try {
    return {
      numbers: new Intl.NumberFormat(locale),
      ordinals: new Intl.PluralRules(locale, { type: "ordinal" }),
    }
  } catch {
    return {
      numbers: new Intl.NumberFormat("en"),
      ordinals: new Intl.PluralRules("en", { type: "ordinal" }),
    }
  }
}

/** Public static presentation labels, with only negotiated exact-locale overrides. */
export function themePresentationLabels(
  snapshot: Pick<RuntimeSnapshot, "locale" | "presentationCopy">,
): Record<PresentationCopyKey, string> {
  const selected =
    resources[normalizePresentationLocale(snapshot.locale) ?? "en"]

  return Object.fromEntries(
    PRESENTATION_COPY_KEYS.map((key) => {
      const path = key.split(".").slice(1)

      return [
        key,
        snapshot.presentationCopy?.[key] ??
          valueAt(selected.show, path) ??
          valueAt(resources.en.show, path) ??
          "",
      ]
    }),
  ) as Record<PresentationCopyKey, string>
}

/** The same source strings as native controls; no independent translation copy. */
export function themeControlLabels(
  locale: string,
  presentationCopy?: PresentationCopy,
) {
  const language = normalizePresentationLocale(locale) ?? "en"
  const selected = resources[language]
  const text = (group: keyof NativeLabels, ...path: string[]) =>
    valueAt(selected[group], path) ?? valueAt(resources.en[group], path) ?? ""
  const { numbers, ordinals } = localeFormatters(locale.replaceAll("_", "-"))

  return {
    time: text("game", "hud", "time"),
    estimate: text("game", "estimation", "yourAnswer"),
    estimationRange: (min: number, max: number) =>
      text("game", "estimation", "rangeHint")
        .replaceAll("{{min}}", numbers.format(min))
        .replaceAll("{{max}}", numbers.format(max)),
    join: text("game", "joinInstruction"),
    qr: text("game", "showQrCode"),
    pin: text("game", "pinLabel"),
    phone: text("roster", "phoneLabel"),
    leaderboard: text("game", "leaderboard"),
    selected:
      presentationCopy?.["tadazzShow.v4.choiceSelected"] ??
      text("show", "v4", "choiceSelected"),
    seconds: (seconds: number) =>
      text("interludes", "secondsRemaining").replaceAll(
        "{{seconds}}",
        numbers.format(seconds),
      ),
    points: (points: number) =>
      `${numbers.format(points)} ${text("result", "table", "points")}`,
    rank: (rank: number) =>
      (
        valueAt(selected.game, [`rank_ordinal_${ordinals.select(rank)}`]) ??
        valueAt(selected.game, ["rank_ordinal_other"]) ??
        valueAt(resources.en.game, ["rank_ordinal_other"]) ??
        ""
      ).replaceAll("{{count}}", numbers.format(rank)),
  }
}
