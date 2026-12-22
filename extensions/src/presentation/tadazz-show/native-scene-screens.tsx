import { aroundTheWorldClip } from "../../core/show-themes/around-the-world"
import { AroundTheWorldScene } from "../celebrations/AroundTheWorldMotion"
import { BIG12_DESIGN_ID, big12SceneRound } from "../../core/big12-scene"
import { Big12Cinematic } from "../celebrations/Big12Motion"
import { PerfectPairScene } from "../perfect-pair-instructions/PerfectPairMotion"
import { perfectPairClip, perfectPairTributeTitle } from "../../core/perfect-pair-scene"
import { BirthdayScene } from "../celebrations/BirthdayMotion"
import { ThroughTheYearsScene } from "../celebrations/ThroughTheYearsMotion"
import { throughTheYearsClip } from "../../core/show-themes/through-the-years"
// oxlint-disable typescript/no-unnecessary-condition -- Native recap snapshots may have empty option arrays; preserve existing runtime guards.
import { CatalogueOpening, QuestBlocks } from "../tadazz-v4/CatalogueStageArt"
import { useEffect, useState, type ReactNode, type CSSProperties } from "react"
import {
  useOptionalShowTheme,
  useThemeEditableElement,
  useThemeVisualSlot,
} from "../show-themes/context"
import {
  FamilyFrame,
  FamilyMixupEvent,
  familyRoundHeading,
} from "../family-mixup/FamilyMixupScene"
import {
  SchoolFilesOpening,
  SchoolFilesWinner,
  SchoolFilesNativeFrame,
} from "../school-files/SchoolFilesScene"
import { SCHOOL_FILES_THEME_VERSION } from "../../core/show-themes/approved-theme-versions"
import type { ShowThemeSlotId } from "../../core/show-themes/selection"
import { useTranslation } from "react-i18next"
import type { ActiveSceneData } from "../../core/studio-timeline-schema"
import type { SceneDescriptor } from "./presentation-scene"
import { CLASSIC_RECAP_MAX_ITEMS } from "./recap-page-limit"
import { StageFitText } from "../stage-fit-text"
import { resolveThemeBackdrop } from "../../core/show-themes/resolve"
import { resolveOpeningCover } from "../../core/show-themes/opening-cover"
import { OpeningCover } from "../show-themes/OpeningCover"
import { hasAuthoredCinematicContent } from "./show-director"
import { themeSlotForSceneKind } from "../show-themes/scene"
import { mediaCopyContrastStyle } from "./media-copy-contrast"

// Shared native data screens retain their content while the selected theme
// owns the surrounding frame. Family is the first compiled implementation.
function NativeSceneFrame({
  slot,
  children,
}: {
  slot: ShowThemeSlotId
  children: ReactNode
}) {
  const theme = useOptionalShowTheme()
  const activeSlot = useThemeVisualSlot() ?? slot

  if (
    !theme ||
    theme.definition.id === "tadazz-classic" ||
    theme.definition.id === "razzia-original"
  ) {
    return children
  }

  if (
    theme.definition.id === "school-files" &&
    theme.definition.version === SCHOOL_FILES_THEME_VERSION
  ) {
    return (
      <SchoolFilesNativeFrame slot={activeSlot}>
        {children}
      </SchoolFilesNativeFrame>
    )
  }

  const tone = theme.slots[activeSlot].surfaceTone
  const { tokens } = theme.definition
  const isDark = tone === "dark"
  const ink = isDark ? "#fff5db" : tokens.foreground
  const content = (
    <div
      className="tdz-native-theme-screen"
      data-native-theme={theme.definition.id}
      style={
        {
          "--native-screen-ink": ink,
          "--native-screen-accent": isDark ? "#ffdb81" : tokens.accent,
          "--native-screen-panel": isDark ? "#142a60" : tokens.background,
          "--native-recap-secondary": ink,
          color: ink,
          fontFamily:
            tokens.fontId === "rubik"
              ? '"Rubik Variable", Rubik, sans-serif'
              : "inherit",
        } as CSSProperties
      }
    >
      {children}
    </div>
  )

  return theme.definition.id === "family-mixup" ? (
    <FamilyFrame slot={slot} className="fm-native-event">
      {content}
    </FamilyFrame>
  ) : (
    content
  )
}

// Native Classic custom-screen primitives, shared by the live show and editor.
// These use the canonical 1920x1080 stage slot and its existing CSS.

export function TadazzStartTitleScreen({
  subject,
  countdown,
}: {
  subject: string
  countdown?: number
}) {
  const family = useOptionalShowTheme()?.definition.id === "family-mixup"

  if (!family) {
    return (
      <div className="tz-x-center" data-testid="tadazz-screen-start">
        <div className="tz-x-headline">{subject}</div>
        {countdown !== undefined && <div className="tz-x-big">{countdown}</div>}
      </div>
    )
  }

  return (
    <NativeSceneFrame slot="opening">
      <section className="fm-show-start" data-testid="tadazz-screen-start">
        <StageFitText
          as="h2"
          className="fm-show-start-title"
          text={subject}
          minFontSize={45}
        />
        {countdown !== undefined && (
          <div className="fm-show-start-number" role="timer">
            {countdown}
          </div>
        )}
      </section>
    </NativeSceneFrame>
  )
}

export function TadazzMessageScreen({
  eyebrow,
  headline,
  sub,
  element,
  hasAuthoredMedia,
  mediaTitleOverlay = false,
  visualSlot,
}: {
  eyebrow?: string
  headline?: string
  sub?: string
  element?: "results" | "leaderboard"
  hasAuthoredMedia?: boolean
  mediaTitleOverlay?: boolean
  visualSlot?: ShowThemeSlotId
}) {
  const theme = useOptionalShowTheme()
  const slot =
    useThemeVisualSlot() ??
    visualSlot ??
    (element === "leaderboard" ? "leaderboard" : "resultsReveal")

  if (
    slot === "interlude" &&
    theme?.definition.id === "number-quest" &&
    !hasAuthoredMedia
  ) {
    return (
      <section
        className="interlude-panel quest-copy"
        data-testid="tadazz-screen-message"
      >
        {eyebrow && <div className="interlude-mini">{eyebrow}</div>}
        <h2 className="interlude-title" data-studio-element="title" dir="auto">
          {headline}
        </h2>
        {sub && (
          <div
            className="interlude-sub"
            data-studio-element="subtitle"
            dir="auto"
          >
            {sub}
          </div>
        )}
        <QuestBlocks title={headline} />
      </section>
    )
  }

  // Match the original School interlude in both native presentation routes.
  if (
    slot === "interlude" &&
    theme?.definition.id === "school-files" &&
    theme.definition.version === SCHOOL_FILES_THEME_VERSION &&
    !hasAuthoredMedia
  ) {
    return (
      <SchoolFilesNativeFrame slot={slot} transition>
        <section
          className="og-interlude interlude-panel"
          data-testid="tadazz-screen-message"
          data-studio-element={element}
        >
          <span className="og-scene-symbol" aria-hidden="true">
            ✦
          </span>
          {eyebrow && <span className="interlude-mini">{eyebrow}</span>}
          {headline && (
            <h2
              className="interlude-title"
              data-studio-element="title"
              dir="auto"
            >
              {headline}
            </h2>
          )}
          {headline && sub && (
            <div className="interlude-rule" aria-hidden="true" />
          )}
          {sub && (
            <p
              className="interlude-sub"
              data-studio-element="subtitle"
              dir="auto"
            >
              {sub}
            </p>
          )}
        </section>
      </SchoolFilesNativeFrame>
    )
  }

  return (
    <NativeSceneFrame
      slot={element === "leaderboard" ? "leaderboard" : "resultsReveal"}
    >
      <div
        className="tz-x-center"
        data-testid="tadazz-screen-message"
        data-studio-element={element}
        data-media-title-contrast={mediaTitleOverlay ? "true" : undefined}
      >
        {eyebrow && <div className="tz-x-sub">{eyebrow}</div>}
        {headline && (
          <div
            className="tz-x-headline"
            data-studio-element="title"
            dir={mediaTitleOverlay ? "auto" : undefined}
            style={
              mediaTitleOverlay
                ? mediaCopyContrastStyle(theme?.elements?.title)
                : undefined
            }
          >
            {headline}
          </div>
        )}
        {sub && (
          <div
            className="tz-x-sub"
            data-studio-element="subtitle"
            dir={mediaTitleOverlay ? "auto" : undefined}
            style={{
              letterSpacing: ".14em",
              fontSize: 28,
              ...(mediaTitleOverlay
                ? mediaCopyContrastStyle(theme?.elements?.subtitle)
                : undefined),
            }}
          >
            {sub}
          </div>
        )}
      </div>
    </NativeSceneFrame>
  )
}

export function TadazzCountdownScreen({
  title,
  startedAt,
  seconds,
  controlledTimeMs,
}: {
  title?: string
  startedAt?: number
  seconds: number
  controlledTimeMs?: number
}) {
  const compute = () =>
    Math.max(
      0,
      Math.ceil(seconds - (Date.now() - (startedAt ?? Date.now())) / 1000),
    )
  const [left, setLeft] = useState(compute)
  useEffect(() => {
    if (controlledTimeMs !== undefined) {
      return
    }

    const id = setInterval(() => setLeft(compute()), 250)

    return () => clearInterval(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startedAt, seconds, controlledTimeMs])
  const displayed =
    controlledTimeMs === undefined
      ? left
      : Math.max(0, Math.ceil(seconds - controlledTimeMs / 1000))

  return (
    <NativeSceneFrame slot="interlude">
      <div className="tz-x-center" data-testid="tadazz-screen-countdown">
        {title && (
          <div className="tz-x-sub" data-studio-element="title">
            {title}
          </div>
        )}
        <div className="tz-x-big" data-studio-element="timer">
          {displayed}
        </div>
      </div>
    </NativeSceneFrame>
  )
}

export function TadazzRecapScreen({
  title,
  recap,
}: {
  title?: string
  recap: NonNullable<ActiveSceneData["answerRecap"]>
}) {
  const { t } = useTranslation()
  const tx = (key: string, fallback: string) =>
    t(`extensions:tadazzShow.${key}`, { defaultValue: fallback })
  const items = recap.items.slice(
    0,
    Math.max(1, Math.min(CLASSIC_RECAP_MAX_ITEMS, recap.maxItemsPerPage || 4)),
  )

  return (
    <NativeSceneFrame slot="resultsReveal">
      <div className="tz-x-fill" data-testid="tadazz-screen-recap">
        <div className="tz-x-eyebrow">
          {tx("recapEyebrow", "THE AUDIENCE HAS SPOKEN")}
        </div>
        <div
          className="tz-x-title"
          data-studio-element="title"
          style={{ fontSize: 72 }}
        >
          {title || tx("recapTitle", "ANSWER RECAP")}
        </div>
        <div className="tz-x-underline" />
        <div className="tz-recap-rows" data-studio-element="results">
          {items.length === 0 && (
            <div className="tz-x-sub" style={{ textAlign: "center" }}>
              {tx("noResponses", "No responses recorded yet.")}
            </div>
          )}
          {items.map((item) => {
            const option =
              (recap.mode === "correctAnswer"
                ? item.correctOptions?.[0]
                : undefined) ?? item.winningOptions[0]

            return (
              <div key={item.questionId} className="tz-leader-row tz-recap-row">
                <div className="tz-rank">{item.questionNumber}</div>
                <div className="tz-team-name">
                  <div
                    style={{
                      fontSize: 22,
                      color: "var(--native-recap-secondary, #d1b1ff)",
                      fontWeight: 800,
                    }}
                  >
                    {item.questionText}
                  </div>
                  <div>
                    {option
                      ? option.label
                      : tx("noResponses", "No responses recorded yet.")}
                  </div>
                </div>
                {option?.imageUrl && (
                  <img src={option.imageUrl} alt={option.alt || option.label} />
                )}
                {option && recap.showPercentages && (
                  <div className="tz-team-score">
                    {Math.round(option.percentage)}%
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </NativeSceneFrame>
  )
}

export function TadazzSceneTitleScreen({
  scene,
  elapsedMs,
  paused,
  reducedMotion,
}: {
  scene: SceneDescriptor
  elapsedMs?: number
  paused?: boolean
  reducedMotion?: boolean
}) {
  const theme = useOptionalShowTheme()
  const boundedArtwork = useThemeEditableElement("theme:interim-art")
  const layeredArtwork = useThemeEditableElement("theme:interim-layer")
  const hasLayeredArtwork = Boolean(
    layeredArtwork.style?.imageUrl && !layeredArtwork.declaration?.placement,
  )
  const artwork = hasLayeredArtwork ? layeredArtwork : boundedArtwork
  const slot = useThemeVisualSlot() ?? themeSlotForSceneKind(scene.kind)
  const backdrop = theme
    ? resolveThemeBackdrop(theme, "opening", scene.background)
    : undefined
  const cover =
    scene.kind === "opening"
      ? resolveOpeningCover(theme, {
          backgroundUrl: backdrop?.url,
          backgroundFill: backdrop?.fill,
          backgroundTreatment: backdrop?.treatment,
          hasAuthoredMedia: hasAuthoredCinematicContent(scene),
        })
      : undefined

  if (
    theme?.definition.id === "birthday-spotlight" &&
    scene.birthday &&
    (scene.kind === "opening" || scene.kind === "transition")
  ) {
    return (
      <BirthdayScene
        key={scene.id}
        scene={scene}
        elapsedMs={elapsedMs}
        paused={paused}
        reducedMotion={reducedMotion}
      />
    )
  }

  const worldClip = aroundTheWorldClip(theme?.definition, scene)
  if (worldClip) {
    return (
      <AroundTheWorldScene
        key={scene.id}
        clip={worldClip}
        scene={scene}
        elapsedMs={elapsedMs}
        paused={paused}
        reducedMotion={reducedMotion}
      />
    )
  }

  if (
    scene.kind === "opening" &&
    (theme?.definition.id === "time-travellers" ||
      theme?.definition.id === "around-the-world" ||
      theme?.definition.id === "staff-party" ||
      theme?.definition.id === "number-quest") &&
    !scene.background &&
    !hasAuthoredCinematicContent(scene)
  ) {
    return (
      <CatalogueOpening
        id={theme.definition.id}
        title={scene.title}
        subtitle={scene.subtitle ?? scene.description}
      />
    )
  }

  if (theme?.definition.id === BIG12_DESIGN_ID && !scene.background && !hasAuthoredCinematicContent(scene)) {
    const title = scene.title?.trim()
    const rawSubtitle = (scene.subtitle ?? scene.description)?.trim()
    const subtitle = rawSubtitle?.replace(/\[(Name|Photo)\]/giu, "").trim() || undefined
    const round = big12SceneRound({ kind: scene.kind, key: scene.id, round: scene.round })
    const clip = scene.kind === "opening"
      ? "opening"
      : scene.big12Role ?? (scene.kind === "transition" && title
        ? round
          ? "round"
          : scene.id === "results-are-in" || title === "The Results Are In…"
            ? "envelope"
            : scene.id === "one-last-question" || title === "One Last Question!"
              ? "last-question"
              : scene.id === "tribute" || /^(?:mazel|mazal) tov[!.]?$/iu.test(title)
                ? "tribute"
                : undefined
        : undefined)
    if (clip && (clip === "opening" || title || subtitle)) {
      return (
        <Big12Cinematic
          key={scene.id}
          clip={clip}
          round={round}
          cover={cover}
          title={title && !/\[(Name|Photo)\]/iu.test(title) ? title : clip === "tribute" ? "Mazal Tov!" : undefined}
          subtitle={subtitle}
          elapsedMs={elapsedMs}
          paused={paused}
          reducedMotion={reducedMotion}
        />
      )
    }
  }

  const throughYears = throughTheYearsClip(theme?.definition, scene)
  if (throughYears && (throughYears !== "opening" || cover)) {
    return (
      <ThroughTheYearsScene
        key={scene.id}
        scene={scene}
        clip={throughYears}
        cover={cover}
        elapsedMs={elapsedMs}
        paused={paused}
        reducedMotion={reducedMotion}
      />
    )
  }

  const perfectPair = perfectPairClip(theme?.definition, scene)
  if (perfectPair && !scene.background && !hasAuthoredCinematicContent(scene) && (perfectPair !== "opening" || cover)) {
    if (perfectPair === "opening" && cover && paused && !elapsedMs) {
      return <OpeningCover cover={cover} title={scene.title} subtitle={scene.subtitle ?? scene.description} />
    }
    return (
      <PerfectPairScene
        key={scene.id}
        clip={perfectPair}
        animate={scene.perfectPair?.kind !== "round" || scene.perfectPair.motion !== "static"}
        repeat={
          perfectPair === "round" &&
          scene.advance !== "onMediaEnd" &&
          (scene.advance === "manual" || scene.endBehavior !== "advanceNext")
        }
        title={perfectPair === "tribute" ? perfectPairTributeTitle(scene.title) : scene.title}
        subtitle={scene.subtitle ?? scene.description}
        names={scene.perfectPair?.kind === "tribute" ? scene.perfectPair.names : undefined}
        imageUrl={scene.perfectPair?.kind === "tribute" ? scene.perfectPair.imageUrl : undefined}
        elapsedMs={elapsedMs}
        paused={paused}
        reducedMotion={reducedMotion}
      />
    )
  }

  if (cover) {
    return (
      <OpeningCover
        cover={cover}
        title={scene.title}
        subtitle={scene.subtitle ?? scene.description}
      />
    )
  }

  // An explicit authored foreground takes precedence over title-based Family
  // art. Shared placement decorations, other scene kinds and unconfigured
  // transitions keep their existing native renderer.
  if (
    scene.kind === "transition" &&
    artwork.style?.imageUrl &&
    !artwork.declaration?.placement &&
    theme &&
    (theme.definition.rendererId === "tadazz-original-stage" ||
      theme.definition.rendererId === "tadazz-classic-stage")
  ) {
    const round = familyRoundHeading(scene.title)
    const subtitle = scene.subtitle ?? scene.description
    const { tokens } = theme.definition
    const dark = theme.slots[slot].surfaceTone === "dark"

    return (
      <section
        className="tdz-illustrated-interim"
        data-testid="tadazz-illustrated-interim"
        data-native-theme={theme.definition.id}
        data-art-layout={hasLayeredArtwork ? "full-frame" : undefined}
        dir="auto"
        style={
          {
            "--interim-ink": dark ? "#fff5db" : tokens.foreground,
            "--interim-accent": tokens.palette.gold,
            "--interim-pill": tokens.palette.royal,
            fontFamily:
              tokens.fontId === "rubik"
                ? '"Rubik Variable", Rubik, sans-serif'
                : "inherit",
          } as CSSProperties
        }
      >
        <div className="tdz-illustrated-interim__copy">
          {round && (
            <p className="tdz-illustrated-interim__round" dir="auto">
              {round.label}
            </p>
          )}
          <h1
            className="tdz-illustrated-interim__title"
            data-studio-element="title"
            dir="auto"
          >
            <StageFitText
              as="span"
              className="tdz-illustrated-interim__text-fit"
              text={round?.title ?? scene.title ?? ""}
              minFontSize={64}
            />
          </h1>
          {subtitle && subtitle !== scene.title && (
            <>
              <div
                className="tdz-illustrated-interim__rule"
                aria-hidden="true"
              />
              <p
                className="tdz-illustrated-interim__subtitle"
                data-studio-element="subtitle"
                dir="auto"
              >
                <StageFitText
                  as="span"
                  className="tdz-illustrated-interim__text-fit"
                  text={subtitle}
                  minFontSize={36}
                />
              </p>
            </>
          )}
        </div>
        <div
          className="tdz-illustrated-interim__art"
          {...artwork.attributes}
          aria-hidden="true"
        >
          <img src={artwork.style.imageUrl} alt="" />
        </div>
      </section>
    )
  }

  if (
    theme?.definition.id === "school-files" &&
    theme.definition.version === SCHOOL_FILES_THEME_VERSION
  ) {
    if (scene.kind === "opening") {
      return (
        <SchoolFilesOpening
          title={scene.title}
          subtitle={scene.subtitle ?? scene.description}
        />
      )
    }

    if (scene.kind === "closing") {
      return (
        <SchoolFilesWinner
          title={scene.title}
          subtitle={scene.subtitle ?? scene.description}
        />
      )
    }
  }

  if (theme?.definition.id === "family-mixup") {
    return <FamilyMixupEvent scene={scene} />
  }

  return (
    <TadazzMessageScreen
      headline={scene.title}
      sub={scene.subtitle ?? scene.description}
      visualSlot={slot}
      hasAuthoredMedia={hasAuthoredCinematicContent(scene)}
      mediaTitleOverlay={
        scene.kind === "media" && hasAuthoredCinematicContent(scene)
      }
    />
  )
}
