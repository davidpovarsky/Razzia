import { useEffect, useRef, useState } from "react"
import { useRouterState } from "@tanstack/react-router"
import { useTranslation } from "react-i18next"
import { useFormContext } from "react-hook-form"
import { supportEditorTargetFromHash } from "@razzia/extensions/core"
import { useQuizzEditor } from "@razzia/web/features/quizz/contexts/quizz-editor-context"
import { useStudioEditor } from "./studio-editor-context"
import { getStudioSupportTarget } from "./studio-support-navigation-model"

function supportNavigationStatusLabel(
  state: "opened" | "unavailable",
  he: boolean,
) {
  if (state === "opened") {
    return he ? "רכיב היעד פתוח" : "Requested control opened"
  }

  return he
    ? "הרכיב אינו זמין במסך הנבחר"
    : "The control is unavailable on the selected screen"
}

// Native UI bridge: only registered targets and ephemeral view operations.
// It never saves, starts, deletes, shuffles, or imports anything automatically.
// Route authentication and the editor's existing unsaved-exit guard remain intact.
export function StudioSupportNavigation() {
  const hash = useRouterState({ select: (state) => state.location.hash })
  const id = supportEditorTargetFromHash(
    hash || (typeof window === "undefined" ? "" : window.location.hash),
  )
  const plan = getStudioSupportTarget(id)
  const { quizzId, extrasStatus, conflict } = useQuizzEditor()
  const {
    activeTab,
    setActiveTab,
    pendingDraft,
    pendingConversion,
    draftConflict,
  } = useStudioEditor()
  const {
    formState: { isSubmitting },
  } = useFormContext()
  const { i18n } = useTranslation()
  const [result, setResult] = useState<{
    id: string
    state: "opened" | "unavailable"
  } | null>(null)
  const requestKey = quizzId && id ? `${quizzId}:${id}` : null
  const currentResult = result?.id === requestKey ? result.state : null
  const consumed = useRef<{ id: string | null; finished: boolean }>({
    id: null,
    finished: false,
  })

  useEffect(() => {
    if (consumed.current.id !== requestKey) {
      consumed.current = { id: requestKey, finished: false }
    }

    if (
      consumed.current.finished ||
      !requestKey ||
      !id ||
      !plan ||
      !quizzId ||
      extrasStatus !== "ready" ||
      isSubmitting ||
      conflict ||
      pendingDraft ||
      pendingConversion ||
      draftConflict
    ) {
      return
    }

    // A tab switch is a native, ephemeral action and does not leave this game.
    if (plan.tab && plan.tab !== activeTab) {
      setActiveTab(plan.tab)

      return
    }

    let cancelled = false
    let timer = 0
    let attempts = 0
    let panelRequested = false
    let inspectorRequested = false
    let libraryRequested = false
    const root = document.querySelector<HTMLElement>("[data-studio-help-root]")
    const visible = (element: HTMLElement) =>
      !element.closest("[hidden]") &&
      element.getClientRects().length > 0 &&
      getComputedStyle(element).visibility !== "hidden"
    const focusable = (element: HTMLElement) =>
      !element.matches(":disabled,[aria-disabled=true]") && visible(element)
    const find = (selector: string) =>
      Array.from(root?.querySelectorAll<HTMLElement>(selector) ?? [])
    let highlighted: HTMLElement | null = null
    let removeTabIndex = false
    const finish = (state: "opened" | "unavailable") => {
      if (!cancelled) {
        consumed.current.finished = true
        setResult({ id: requestKey, state })
      }
    }
    const later = () => {
      if (cancelled) {
        return
      }

      attempts += 1

      if (attempts >= 30) {
        finish("unavailable")

        return
      }

      timer = window.setTimeout(attempt, 60)
    }
    const attempt = () => {
      if (cancelled) {
        return
      }

      if (
        !root ||
        root.inert ||
        document.querySelector('[role="alertdialog"][data-state="open"]')
      ) {
        later()

        return
      }

      if (plan.panel && !panelRequested) {
        const panel = find(`[data-studio-help-panel="${plan.panel}"]`).at(0)

        if (panel?.hidden) {
          const trigger = find(
            `[data-studio-help-panel-toggle="${plan.panel}"]`,
          ).find(focusable)

          if (!trigger) {
            later()

            return
          }

          panelRequested = true
          trigger.click()
          later()

          return
        }
      }

      if (plan.inspectorTab && !inspectorRequested) {
        const tab = find(
          `[data-studio-help-inspector-tab="${plan.inspectorTab}"]`,
        ).find(focusable)

        if (!tab) {
          later()

          return
        }

        inspectorRequested = true

        if (tab.getAttribute("aria-selected") !== "true") {
          tab.click()
          later()

          return
        }
      }

      if (!plan.selector) {
        finish("opened")

        return
      }

      if (libraryRequested) {
        const dialog = document.querySelector<HTMLElement>(
          '[data-testid="studio-question-library"]',
        )

        if (dialog && visible(dialog)) {
          finish("opened")

          return
        }

        later()

        return
      }

      // Only selectors compiled from the original help registry; no selectors
      // or callbacks arrive from the model or the hash.
      const elements = plan.selector
        .split(",")
        .flatMap((selector) => find(selector.trim()))
      const element =
        elements.find(visible) ??
        elements.find(
          (e) => !e.closest("[hidden]") && e.closest("details:not([open])"),
        )

      if (!element) {
        later()

        return
      }

      for (
        let parent: HTMLElement | null = element;
        parent && parent !== root;
        parent = parent.parentElement
      ) {
        if (parent instanceof HTMLDetailsElement) {
          parent.open = true
        }
      }

      if (!visible(element)) {
        later()

        return
      }

      element.scrollIntoView({
        block: "nearest",
        inline: "nearest",
        behavior: "instant",
      })
      highlighted = element
      element.dataset.supportNavigationFocus = "true"

      // A disabled button is a useful destination but cannot be activated.
      // Only the library browser is an explicitly registered non-mutating dialog.
      if (plan.action === "open-question-library") {
        if (!focusable(element)) {
          finish("unavailable")

          return
        }

        libraryRequested = true
        element.click()
        later()

        return
      }

      if (!element.matches(":disabled,[aria-disabled=true]")) {
        if (element.tabIndex < 0 && !element.hasAttribute("tabindex")) {
          element.setAttribute("tabindex", "-1")
          removeTabIndex = true
        }

        element.focus({ preventScroll: true })
      }

      finish("opened")
    }
    timer = window.setTimeout(attempt, 0)

    return () => {
      cancelled = true
      window.clearTimeout(timer)

      if (highlighted) {
        delete highlighted.dataset.supportNavigationFocus

        if (removeTabIndex) {
          highlighted.removeAttribute("tabindex")
        }
      }
    }
  }, [
    id,
    requestKey,
    plan,
    quizzId,
    activeTab,
    extrasStatus,
    isSubmitting,
    conflict,
    pendingDraft,
    pendingConversion,
    draftConflict,
    setActiveTab,
  ])

  if (!id || !currentResult) {
    return null
  }

  const he = i18n.dir() === "rtl"

  return (
    <>
      <style>
        {
          '[data-support-navigation-focus="true"]{outline:2px solid currentColor;outline-offset:3px;}'
        }
      </style>
      <span
        className="sr-only"
        role="status"
        data-testid="studio-support-navigation-status"
        data-state={currentResult}
      >
        {supportNavigationStatusLabel(currentResult, he)}
      </span>
    </>
  )
}
