import { describe, expect, it } from "vitest"
import { SUPPORT_NAVIGATION_TARGETS } from "@razzia/extensions/core/support-navigation"
import { getStudioSupportTarget } from "./studio-support-navigation-model"
import { HELP_TOPIC_IDS } from "./studio-help-content"
import { STUDIO_HELP_TARGETS } from "./studio-help-model"

describe("Native support navigation mapping", () => {
  it("has a native view plan for all advertised bridge targets", () => {
    const targets = SUPPORT_NAVIGATION_TARGETS.filter(
      (t) => t.mode === "bridge",
    )

    expect(targets).toHaveLength(28)

    for (const target of targets) {
      expect(getStudioSupportTarget(target.id), target.id).not.toBeNull()
    }
  })

  it("uses the original native help registry", () => {
    for (const topic of HELP_TOPIC_IDS) {
      expect(getStudioSupportTarget(`editor.${topic}`)).toBe(
        STUDIO_HELP_TARGETS[topic],
      )
    }
  })

  it("keeps mutations separate from navigation", () => {
    for (const target of SUPPORT_NAVIGATION_TARGETS) {
      const plan = getStudioSupportTarget(target.id)

      if (target.id === "editor.question-library") {
        expect(plan?.action).toBe("open-question-library")
      } else {
        expect(plan?.action).toBeUndefined()
      }
    }

    expect(getStudioSupportTarget("editor.unknown")).toBeNull()
    expect(getStudioSupportTarget("studio.games")).toBeNull()
  })
})
