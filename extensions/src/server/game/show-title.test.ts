import { describe, expect, it } from "vitest"
import { admitRoomThemeSequence } from "@razzia/socket/services/theme-installation"
import { createDefaultQuizExtrasV2 } from "../../core/index"
import { ExtensionGameSession } from "./session"

describe.each(["manager", "player"] as const)(
  "saved native show title for %s",
  (role) => {
    it.each(["Stern Family Evening", "ערב משפחת שטרן"])(
      "admits and projects %s without requiring a custom composition",
      (title) => {
        const extras = createDefaultQuizExtrasV2(
          "synthetic-title-quiz",
          [crypto.randomUUID()],
          "a".repeat(64),
        )
        extras.defaults.showTheme = {
          id: "family-mixup",
          version: "1.1.0",
          overrides: {},
        }
        const resources = admitRoomThemeSequence(
          "synthetic-owner",
          extras,
          title,
        )
        const session = new ExtensionGameSession(
          "synthetic-title-room",
          extras,
          null,
          null,
          resources,
        )
        const snapshot = session.getStateSnapshot(role, []).extras
        expect(snapshot.applicationCompositionTitle).toBe(title)
        expect(snapshot).not.toHaveProperty("applicationCompositionJson")
        expect(snapshot).not.toHaveProperty("applicationCompositionUnavailable")
      },
    )
  },
)
