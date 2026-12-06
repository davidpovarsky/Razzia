import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type PropsWithChildren,
} from "react"
import { createPortal } from "react-dom"
import { CircleHelp, Compass, Layers, MousePointer2, X } from "lucide-react"
import { useTranslation } from "react-i18next"
import { getTimelineKindOptions } from "@razzia/extensions/editor"
import Button from "@razzia/web/components/Button"
import type { TimelineItemKind } from "@razzia/extensions/core"
import { useStudioEditor, type StudioTab } from "./studio-editor-context"
import {
  getStudioHelpCopy,
  HELP_TOPIC_IDS,
  type StudioHelpTopicId,
} from "./studio-help-content"
import {
  clipStudioHelpTarget,
  helpTopicFromSemanticElement,
  placeStudioHelpCard,
  STUDIO_HELP_TARGETS,
  STUDIO_HELP_TOUR,
  type HelpRect,
} from "./studio-help-model"
import "./studio-help.css"

type HelpMode = "menu" | "tour" | "inspect" | "explain" | null
const HelpContext = createContext<{
  open: (invoker?: HTMLElement) => void
} | null>(null)
const getRoot = () =>
  document.querySelector<HTMLElement>("[data-studio-help-root]")
const isVisible = (element: HTMLElement) =>
  !element.closest("[hidden]") &&
  element.getClientRects().length > 0 &&
  getComputedStyle(element).visibility !== "hidden"
const getViewport = (): HelpRect => ({
  left: window.visualViewport?.offsetLeft ?? 0,
  top: window.visualViewport?.offsetTop ?? 0,
  width: window.visualViewport?.width ?? window.innerWidth,
  height: window.visualViewport?.height ?? window.innerHeight,
})
const getDrawer = () =>
  getRoot()?.querySelector<HTMLElement>(
    '.editor-workspace-panel[role="dialog"]:not([hidden])',
  )?.dataset.studioHelpPanel ?? null
interface ScrollPosition {
  element: HTMLElement
  selector?: string
  left: number
  top: number
}
interface HelpRestoration {
  phase: "panels" | "focus"
  tab: StudioTab
  panel: string | null
  inspectorTab: string | null
  positions: ScrollPosition[]
  windowScroll: { x: number; y: number }
  origin: HTMLElement | null
}
const rememberScroll = (): ScrollPosition[] =>
  Array.from(getRoot()?.querySelectorAll<HTMLElement>("*") ?? [])
    .filter(
      (element) =>
        element.scrollTop > 0 ||
        element.scrollLeft > 0 ||
        element.scrollHeight > element.clientHeight ||
        element.scrollWidth > element.clientWidth,
    )
    .map((element) => {
      const panel = element.closest<HTMLElement>("[data-studio-help-panel]")
      let selector: string | undefined = undefined

      if (element.matches(".editor-workspace-panel-body") && panel) {
        selector = `[data-studio-help-panel="${panel.dataset.studioHelpPanel}"] .editor-workspace-panel-body`
      } else if (element.dataset.testid) {
        selector = `[data-testid="${element.dataset.testid}"]`
      } else if (element.matches(".studio-next-page")) {
        selector = ".studio-next-page"
      }

      return {
        element,
        selector,
        left: element.scrollLeft,
        top: element.scrollTop,
      }
    })

export function StudioHelpButton() {
  const help = useContext(HelpContext)
  const { i18n } = useTranslation()
  const copy = getStudioHelpCopy(i18n.resolvedLanguage ?? i18n.language)

  if (!help) {
    return null
  }

  return (
    <Button
      type="button"
      size="sm"
      onClick={(event) => help.open(event.currentTarget)}
      className="studio-header-help ux-editor-secondary"
      data-testid="studio-help-button"
      aria-label={copy.help}
      title={copy.help}
    >
      <CircleHelp size={19} aria-hidden="true" />
      <span className="sr-only">{copy.help}</span>
    </Button>
  )
}

/** Help owns only ephemeral UI state. It never calls document mutations. */
export function StudioHelpProvider({ children }: PropsWithChildren) {
  const { activeTab, setActiveTab, selectedTimelineItem } = useStudioEditor()
  const { t, i18n } = useTranslation()
  const copy = getStudioHelpCopy(i18n.resolvedLanguage ?? i18n.language)
  const [mode, setMode] = useState<HelpMode>(null)
  const [restoration, setRestoration] = useState<HelpRestoration | null>(null)
  const [step, setStep] = useState(0)
  const [chosenTopic, setChosenTopic] = useState<StudioHelpTopicId>("canvas")
  const [rect, setRect] = useState<HelpRect | null>(null)
  const [viewport, setViewport] = useState<HelpRect>(getViewport)
  const [cardHeight, setCardHeight] = useState(320)
  const [targetReady, setTargetReady] = useState(false)
  const dialog = useRef<HTMLElement>(null)
  const origin = useRef<HTMLElement | null>(null)
  const initialTab = useRef<StudioTab | null>(null)
  const initialDrawer = useRef<string | null>(null)
  const initialInspectorTab = useRef<string | null>(null)
  const scrollPositions = useRef<ScrollPosition[]>([])
  const initialWindowScroll = useRef({ x: 0, y: 0 })
  const details = useRef(new Map<HTMLDetailsElement, boolean>())
  const clickedTarget = useRef<HTMLElement | null>(null)
  const explainingClick = useRef(false)
  const internalUiAction = useRef(false)
  const suppressClickUntil = useRef(0)
  const id = useId()
  const tour = useMemo(
    () =>
      STUDIO_HELP_TOUR.filter((topic) => {
        if (
          !selectedTimelineItem &&
          ["question", "answers", "timer", "media"].includes(topic)
        ) {
          return false
        }

        return topic !== "answers" || selectedTimelineItem?.kind === "question"
      }),
    [selectedTimelineItem],
  )
  const topic =
    mode === "tour" ? tour[Math.min(step, tour.length - 1)] : chosenTopic
  const screenKinds = getTimelineKindOptions(t)

  const uiClick = useCallback((element: HTMLElement | null | undefined) => {
    // Only explicitly marked, ephemeral drawer and inspector-tab controls.
    internalUiAction.current = true

    try {
      element?.click()
    } finally {
      internalUiAction.current = false
    }
  }, [])
  const restoreDetails = useCallback(() => {
    for (const [element, wasOpen] of details.current) {
      if (element.isConnected) {
        element.open = wasOpen
      }
    }
    details.current.clear()
  }, [])
  const closeDrawer = useCallback(() => {
    uiClick(
      getRoot()?.querySelector<HTMLElement>(
        '.editor-workspace-panel[role="dialog"]:not([hidden]) [data-editor-drawer-close]',
      ),
    )
  }, [uiClick])
  const openDrawer = useCallback(
    (panel: string) => {
      const root = getRoot()
      const content = root?.querySelector<HTMLElement>(
        `[data-studio-help-panel="${panel}"]`,
      )

      if (content?.hidden) {
        uiClick(
          root?.querySelector<HTMLElement>(
            `[data-studio-help-panel-toggle="${panel}"]`,
          ),
        )
      }
    },
    [uiClick],
  )

  const rememberStart = useCallback(
    (invoker?: HTMLElement) => {
      if (initialTab.current !== null) {
        return
      }

      setRestoration(null)
      // Re-entering the preview mounts playOnOpen. Help must never restart it.
      initialTab.current = activeTab === "preview" ? "questions" : activeTab
      initialDrawer.current = getDrawer()
      initialInspectorTab.current =
        getRoot()?.querySelector<HTMLElement>(
          '[data-studio-help-inspector-tab][aria-selected="true"]',
        )?.dataset.studioHelpInspectorTab ?? null
      scrollPositions.current = rememberScroll()
      initialWindowScroll.current = { x: window.scrollX, y: window.scrollY }
      const root = getRoot()
      // Pointer activation does not consistently update focus in every browser.
      const focused =
        invoker?.isConnected && root?.contains(invoker) && isVisible(invoker)
          ? invoker
          : document.activeElement
      const validOrigin =
        focused instanceof HTMLElement &&
        focused !== document.body &&
        focused !== document.documentElement &&
        root?.contains(focused) &&
        !focused.matches(":disabled") &&
        isVisible(focused) &&
        (focused.tabIndex >= 0 ||
          focused.hasAttribute("tabindex") ||
          focused.isContentEditable)
      origin.current = validOrigin
        ? focused
        : (root?.querySelector<HTMLElement>(
            '[data-testid="studio-help-button"]',
          ) ?? null)

      if (activeTab === "preview") {
        setActiveTab("questions")
      }
    },
    [activeTab, setActiveTab],
  )
  const close = useCallback(() => {
    const restoreTab = initialTab.current ?? activeTab
    const restorePanel = initialDrawer.current
    setRestoration({
      phase: "panels",
      tab: restoreTab,
      panel: restorePanel,
      inspectorTab: initialInspectorTab.current,
      positions: scrollPositions.current,
      windowScroll: initialWindowScroll.current,
      origin: origin.current,
    })
    initialTab.current = null
    initialDrawer.current = null
    initialInspectorTab.current = null
    scrollPositions.current = []
    restoreDetails()

    if (activeTab !== restoreTab || getDrawer() !== restorePanel) {
      closeDrawer()
    }

    setMode(null)
    setRect(null)
    clickedTarget.current = null
    setActiveTab(restoreTab)
  }, [activeTab, closeDrawer, restoreDetails, setActiveTab])
  const menu = useCallback(
    (invoker?: HTMLElement) => {
      rememberStart(invoker)
      explainingClick.current = false
      clickedTarget.current = null
      setMode("menu")
      setRect(null)
    },
    [rememberStart],
  )
  const startTour = () => {
    rememberStart()
    restoreDetails()
    explainingClick.current = false
    clickedTarget.current = null
    setActiveTab("questions")
    setStep(0)
    setMode("tour")
  }
  const startInspect = () => {
    rememberStart()
    explainingClick.current = false
    clickedTarget.current = null
    setMode("inspect")
    setRect(null)
  }

  useEffect(() => {
    const root = getRoot()

    if (!root || !mode) {
      return
    }

    const wasInert = root.inert

    if (mode !== "inspect") {
      root.inert = true
    }

    if (mode === "inspect") {
      root.dataset.studioHelpInspect = "true"
    }

    return () => {
      root.inert = wasInert
      delete root.dataset.studioHelpInspect
    }
  }, [mode])

  useEffect(() => {
    if (mode || !restoration || activeTab !== restoration.tab) {
      return
    }

    if (restoration.phase === "panels") {
      if (restoration.panel) {
        openDrawer(restoration.panel)
      }

      if (restoration.inspectorTab) {
        uiClick(
          getRoot()?.querySelector<HTMLElement>(
            `[data-studio-help-inspector-tab="${restoration.inspectorTab}"]`,
          ),
        )
      }

      // The next commit includes the restored drawer and inspector state.
      // oxlint-disable-next-line react/set-state-in-effect -- Restore ephemeral editor UI before returning focus after inert cleanup.
      setRestoration({ ...restoration, phase: "focus" })

      return
    }

    for (const position of restoration.positions) {
      let scroller: HTMLElement | null | undefined = position.element

      if (!scroller.isConnected) {
        scroller = position.selector
          ? getRoot()?.querySelector<HTMLElement>(position.selector)
          : null
      }

      scroller?.scrollTo({
        left: position.left,
        top: position.top,
        behavior: "instant",
      })
    }
    window.scrollTo({
      left: restoration.windowScroll.x,
      top: restoration.windowScroll.y,
      behavior: "instant",
    })
    const root = getRoot()
    let target = restoration.origin

    if (
      !target?.isConnected ||
      !root?.contains(target) ||
      target.matches(":disabled") ||
      target.closest("[inert],[hidden]") ||
      !isVisible(target)
    ) {
      target =
        root?.querySelector<HTMLElement>(
          '[data-testid="studio-help-button"]',
        ) ?? null
    }

    if (
      target?.isConnected &&
      !target.matches(":disabled") &&
      !target.closest("[inert],[hidden]") &&
      isVisible(target)
    ) {
      target.focus({ preventScroll: true })
    }

    // oxlint-disable-next-line react/set-state-in-effect -- Clear completed ephemeral restoration; reopening clears pending state before this effect can run.
    setRestoration(null)
  }, [mode, restoration, activeTab, openDrawer, uiClick])

  useEffect(() => {
    if (!mode) {
      return
    }

    const identify = (target: Element): StudioHelpTopicId => {
      const semantic = target.closest<HTMLElement>(
        "[data-studio-edit-target],[data-studio-element]",
      )
      const explicit = target.closest<HTMLElement>("[data-studio-help]")

      // A specific marked control wins over a broad semantic parent.
      if (explicit && (!semantic || semantic.contains(explicit))) {
        const key = explicit.dataset.studioHelp?.replace(/-page$/u, "") ?? ""

        if (HELP_TOPIC_IDS.includes(key as StudioHelpTopicId)) {
          return key as StudioHelpTopicId
        }
      }

      if (semantic) {
        return helpTopicFromSemanticElement(
          semantic.dataset.studioEditTarget ??
            semantic.dataset.studioElement ??
            "",
        )
      }

      if (explicit) {
        const key = explicit.dataset.studioHelp?.replace(/-page$/u, "") ?? ""

        if (HELP_TOPIC_IDS.includes(key as StudioHelpTopicId)) {
          return key as StudioHelpTopicId
        }
      }

      return "canvas"
    }
    const explainElement = (target: Element) => {
      const element = target.closest<HTMLElement>(
        "button,input,textarea,select,summary,[data-studio-element],[data-studio-edit-target],[data-studio-help]",
      )
      clickedTarget.current =
        element ?? (target instanceof HTMLElement ? target : null)
      explainingClick.current = true
      setChosenTopic(identify(target))
      setMode("explain")
    }
    const pointer = (event: PointerEvent) => {
      if (
        internalUiAction.current ||
        mode !== "inspect" ||
        !(event.target instanceof Element)
      ) {
        return
      }

      if (!getRoot()?.contains(event.target)) {
        return
      }

      event.preventDefault()
      event.stopImmediatePropagation()
      suppressClickUntil.current = Date.now() + 500
      explainElement(event.target)
    }
    const click = (event: MouseEvent) => {
      if (internalUiAction.current) {
        return
      }

      if (Date.now() < suppressClickUntil.current) {
        event.preventDefault()
        event.stopImmediatePropagation()
        suppressClickUntil.current = 0

        return
      }

      // Includes screen-reader/synthetic click activation without pointerdown.
      if (
        mode === "inspect" &&
        event.target instanceof Element &&
        getRoot()?.contains(event.target)
      ) {
        event.preventDefault()
        event.stopImmediatePropagation()
        explainElement(event.target)
      }
    }
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault()
        event.stopImmediatePropagation()
        close()

        return
      }

      // History handlers are on window; a modal/inert tree alone cannot stop them.
      if (
        (event.ctrlKey || event.metaKey) &&
        ["z", "y", "s"].includes(event.key.toLowerCase())
      ) {
        event.preventDefault()
        event.stopImmediatePropagation()

        return
      }

      if (mode === "inspect") {
        if (
          event.target instanceof Element &&
          getRoot()?.contains(event.target) &&
          !["Tab", "Shift", "Control", "Alt", "Meta"].includes(event.key)
        ) {
          event.preventDefault()
          event.stopImmediatePropagation()
          explainElement(event.target)
        }

        return
      }

      if (event.key !== "Tab") {
        return
      }

      const nodes = Array.from(
        dialog.current?.querySelectorAll<HTMLElement>(
          'button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),summary,[tabindex="0"]',
        ) ?? [],
      ).filter(isVisible)
      const first = nodes.at(0)
      const last = nodes.at(-1)

      if (!first) {
        event.preventDefault()
        dialog.current?.focus()
      } else if (
        event.shiftKey &&
        (document.activeElement === first ||
          document.activeElement === dialog.current ||
          !dialog.current?.contains(document.activeElement))
      ) {
        event.preventDefault()
        last?.focus()
      } else if (
        !event.shiftKey &&
        (document.activeElement === last ||
          !dialog.current?.contains(document.activeElement))
      ) {
        event.preventDefault()
        first.focus()
      }
    }
    const beforeInput = (event: Event) => {
      if (
        mode === "inspect" &&
        event.target instanceof Node &&
        getRoot()?.contains(event.target)
      ) {
        event.preventDefault()
      }
    }
    window.addEventListener("keydown", key, true)
    document.addEventListener("pointerdown", pointer, true)
    document.addEventListener("click", click, true)
    document.addEventListener("beforeinput", beforeInput, true)

    return () => {
      window.removeEventListener("keydown", key, true)
      document.removeEventListener("pointerdown", pointer, true)
      document.removeEventListener("click", click, true)
      document.removeEventListener("beforeinput", beforeInput, true)
    }
  }, [mode, close])

  /* oxlint-disable react/set-state-in-effect -- Synchronize ephemeral help layout with external DOM visibility and panel navigation. */
  useEffect(() => {
    if (mode !== "tour" && mode !== "explain") {
      setTargetReady(false)

      return
    }

    const definition = STUDIO_HELP_TARGETS[topic]
    setTargetReady(false)
    setRect(null)

    if (
      !explainingClick.current &&
      definition.tab &&
      definition.tab !== activeTab
    ) {
      setActiveTab(definition.tab)

      return
    }

    let frame = 0
    let preparationFrame = 0
    let settle = 0
    let preparationDone = false
    const root = getRoot()
    const locate = (allowCollapsed = false) => {
      if (
        explainingClick.current &&
        clickedTarget.current?.isConnected &&
        isVisible(clickedTarget.current)
      ) {
        return clickedTarget.current
      }

      for (const selector of definition.selector.split(",")) {
        const element = Array.from(
          root?.querySelectorAll<HTMLElement>(selector.trim()) ?? [],
        ).find(
          (candidate) =>
            !candidate.closest("[hidden]") &&
            (allowCollapsed || isVisible(candidate)),
        )

        if (element) {
          return element
        }
      }

      return null
    }
    const measure = () => {
      const view = getViewport()
      setViewport(view)
      const element = locate()
      const bounds = element?.getBoundingClientRect()
      const next = bounds ? clipStudioHelpTarget(bounds, view) : null
      setRect((current) =>
        JSON.stringify(current) === JSON.stringify(next) ? current : next,
      )
      setTargetReady(Boolean(element))
    }
    const prepare = () => {
      if (!explainingClick.current && !preparationDone) {
        preparationDone = true
        restoreDetails()
        const requested = definition.panel ?? null
        const open = getDrawer()

        if (open && open !== requested) {
          closeDrawer()
        }

        if (requested) {
          openDrawer(requested)
        }

        if (definition.inspectorTab) {
          uiClick(
            root?.querySelector<HTMLElement>(
              `[data-studio-help-inspector-tab="${definition.inspectorTab}"]`,
            ),
          )
        }
      }

      const element = locate(true)

      if (element && !explainingClick.current) {
        let parent: HTMLElement | null = element

        while (parent && parent !== root) {
          if (parent instanceof HTMLDetailsElement) {
            if (!details.current.has(parent)) {
              details.current.set(parent, parent.open)
            }

            parent.open = true
          }

          parent = parent.parentElement
        }

        element.scrollIntoView({
          block: "nearest",
          inline: "nearest",
          behavior: "instant",
        })
      }

      measure()
    }
    preparationFrame = requestAnimationFrame(() => {
      prepare()
      // Drawer visibility and the target's own layout settle in subsequent commits.
      settle = window.setTimeout(prepare, 100)
    })
    const schedule = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        // A docked panel can disappear when an iPad rotates or a split view narrows.
        if (preparationDone && !explainingClick.current && definition.panel) {
          openDrawer(definition.panel)
        }

        measure()
      })
    }
    const resize = new ResizeObserver(schedule)

    if (root) {
      resize.observe(root)
    }

    const mutation = new MutationObserver(schedule)

    if (root) {
      mutation.observe(root, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["hidden", "open", "data-layout"],
      })
    }

    document.addEventListener("scroll", schedule, true)
    window.addEventListener("resize", schedule)
    window.visualViewport?.addEventListener("resize", schedule)
    window.visualViewport?.addEventListener("scroll", schedule)

    return () => {
      cancelAnimationFrame(frame)
      cancelAnimationFrame(preparationFrame)
      window.clearTimeout(settle)
      resize.disconnect()
      mutation.disconnect()
      document.removeEventListener("scroll", schedule, true)
      window.removeEventListener("resize", schedule)
      window.visualViewport?.removeEventListener("resize", schedule)
      window.visualViewport?.removeEventListener("scroll", schedule)
    }
  }, [
    mode,
    topic,
    activeTab,
    closeDrawer,
    openDrawer,
    restoreDetails,
    setActiveTab,
    uiClick,
  ])
  /* oxlint-enable react/set-state-in-effect */

  useEffect(() => {
    if (!mode) {
      return
    }

    const resize = () => setViewport(getViewport())
    resize()
    window.addEventListener("resize", resize)
    window.visualViewport?.addEventListener("resize", resize)
    window.visualViewport?.addEventListener("scroll", resize)

    return () => {
      window.removeEventListener("resize", resize)
      window.visualViewport?.removeEventListener("resize", resize)
      window.visualViewport?.removeEventListener("scroll", resize)
    }
  }, [mode])
  useEffect(() => {
    if (!mode || mode === "inspect") {
      return
    }

    const element = dialog.current

    if (!element) {
      return
    }

    element.querySelector(".studio-help-body")?.scrollTo({ top: 0 })
    const update = () => setCardHeight(element.getBoundingClientRect().height)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    const frame = requestAnimationFrame(() =>
      element.focus({ preventScroll: true }),
    )

    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [mode, topic])
  useEffect(
    () => () => {
      restoreDetails()
    },
    [restoreDetails],
  )

  const placement = placeStudioHelpCard(viewport, rect, {
    cardHeight,
    menu: mode === "menu",
  })
  const showExplanation = (next: StudioHelpTopicId) => {
    explainingClick.current = false
    clickedTarget.current = null
    setChosenTopic(next)
    setMode("explain")
  }
  const value = useMemo(() => ({ open: menu }), [menu])

  return (
    <HelpContext.Provider value={value}>
      {children}
      {mode &&
        createPortal(
          <div
            className="studio-help-layer"
            data-studio-help-ui
            data-help-mode={mode}
            dir={i18n.dir()}
          >
            {mode === "inspect" ? (
              <section
                className="studio-help-inspect-bar"
                data-testid="studio-help-inspect-bar"
                aria-label={copy.help}
                style={{
                  insetInline: 12,
                  bottom: Math.max(
                    12,
                    window.innerHeight - viewport.top - viewport.height + 12,
                  ),
                }}
              >
                <MousePointer2 size={19} aria-hidden="true" />
                <p role="status">{copy.inspectHint}</p>
                <Button
                  type="button"
                  size="sm"
                  className="studio-help-secondary"
                  onClick={() => menu()}
                >
                  {copy.topics}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  className="studio-help-close"
                  data-testid="studio-help-close"
                  onClick={close}
                  aria-label={copy.close}
                >
                  <X size={18} aria-hidden="true" />
                </Button>
              </section>
            ) : (
              <>
                {rect && mode !== "menu" ? (
                  <div
                    className="studio-help-spotlight"
                    data-testid="studio-help-spotlight"
                    data-help-target={topic}
                    style={{
                      left: rect.left,
                      top: rect.top,
                      width: rect.width,
                      height: rect.height,
                    }}
                    aria-hidden="true"
                  />
                ) : (
                  <div className="studio-help-shade" aria-hidden="true" />
                )}
                <section
                  ref={dialog}
                  className="studio-help-card"
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby={`${id}-title`}
                  aria-describedby={mode === "menu" ? undefined : `${id}-body`}
                  tabIndex={-1}
                  data-testid="studio-help-dialog"
                  data-help-mode={mode}
                  data-help-topic={mode === "menu" ? undefined : topic}
                  style={{
                    left: placement.left,
                    top: placement.top,
                    width: placement.width,
                    maxHeight: Math.max(80, viewport.height - 24),
                  }}
                >
                  <div className="studio-help-card-heading">
                    <div>
                      {mode === "tour" && (
                        <span className="studio-help-count">
                          {copy.progress(step + 1, tour.length)}
                        </span>
                      )}
                      <h2 id={`${id}-title`}>
                        {mode === "menu" ? copy.help : copy.topic[topic][0]}
                      </h2>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      className="studio-help-close"
                      data-testid="studio-help-close"
                      onClick={close}
                      aria-label={copy.close}
                    >
                      <X size={19} aria-hidden="true" />
                    </Button>
                  </div>
                  {mode === "menu" ? (
                    <div className="studio-help-body">
                      <div className="studio-help-entry-actions">
                        <Button
                          type="button"
                          className="studio-help-primary"
                          data-testid="studio-help-start"
                          onClick={startTour}
                        >
                          <Compass size={20} aria-hidden="true" />
                          {copy.start}
                        </Button>
                        <Button
                          type="button"
                          className="studio-help-secondary"
                          data-testid="studio-help-inspect"
                          onClick={startInspect}
                        >
                          <MousePointer2 size={20} aria-hidden="true" />
                          {copy.inspect}
                        </Button>
                      </div>
                      <h3>{copy.topics}</h3>
                      <div className="studio-help-topic-list">
                        {HELP_TOPIC_IDS.map((key) => (
                          <Button
                            key={key}
                            type="button"
                            size="sm"
                            className="studio-help-topic"
                            data-testid={`studio-help-topic-${key}`}
                            onClick={() => showExplanation(key)}
                          >
                            {copy.topic[key][0]}
                          </Button>
                        ))}
                      </div>
                      <details
                        className="studio-help-screen-types"
                        data-testid="studio-help-screen-types"
                      >
                        <summary>
                          <Layers size={16} aria-hidden="true" />
                          {copy.screenTypes}
                          <span>{screenKinds.length}</span>
                        </summary>
                        <dl>
                          {screenKinds.map((kind) => (
                            <div key={kind.value}>
                              <dt>{kind.label}</dt>
                              <dd>
                                {copy.screens[kind.value as TimelineItemKind]}
                              </dd>
                            </div>
                          ))}
                        </dl>
                      </details>
                    </div>
                  ) : (
                    <>
                      <div className="studio-help-body" aria-live="polite">
                        <p id={`${id}-body`}>{copy.topic[topic][1]}</p>
                        {!targetReady && (
                          <p
                            className="studio-help-unavailable"
                            data-testid="studio-help-unavailable"
                          >
                            {copy.unavailable}
                          </p>
                        )}
                      </div>
                      <div className="studio-help-footer">
                        {mode === "tour" ? (
                          <>
                            <progress
                              max={tour.length}
                              value={step + 1}
                              aria-label={copy.progress(step + 1, tour.length)}
                            />
                            <div className="studio-help-step-actions">
                              <Button
                                type="button"
                                size="sm"
                                className="studio-help-secondary"
                                data-testid="studio-help-back"
                                disabled={step === 0}
                                onClick={() =>
                                  setStep((current) => Math.max(0, current - 1))
                                }
                              >
                                {copy.back}
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                className="studio-help-primary"
                                data-testid="studio-help-next"
                                onClick={() =>
                                  step === tour.length - 1
                                    ? close()
                                    : setStep((current) => current + 1)
                                }
                              >
                                {step === tour.length - 1
                                  ? copy.done
                                  : copy.next}
                              </Button>
                            </div>
                            <div className="studio-help-quiet-actions">
                              <Button
                                type="button"
                                size="sm"
                                className="studio-help-text"
                                data-testid="studio-help-restart"
                                onClick={startTour}
                              >
                                {copy.restart}
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                className="studio-help-text"
                                onClick={() => menu()}
                              >
                                {copy.topics}
                              </Button>
                            </div>
                          </>
                        ) : (
                          <>
                            <Button
                              type="button"
                              size="sm"
                              className="studio-help-primary"
                              data-testid="studio-help-pick-another"
                              onClick={startInspect}
                            >
                              {copy.pickAnother}
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              className="studio-help-secondary"
                              onClick={() => menu()}
                            >
                              {copy.topics}
                            </Button>
                          </>
                        )}
                      </div>
                    </>
                  )}
                </section>
              </>
            )}
          </div>,
          document.body,
        )}
    </HelpContext.Provider>
  )
}
