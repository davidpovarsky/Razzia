import {
  createContext,
  useContext,
  type CSSProperties,
  type ReactNode,
} from "react"
import { useTranslation } from "react-i18next"
import type { ShowThemeSlotId } from "../../core/show-themes/selection"
import {
  useOptionalShowTheme,
  useThemeVisualSlot,
} from "../show-themes/context"
import { themeSlotForStageScene } from "../show-themes/scene"
import { FullShowSceneView, isFullShowScene } from "../tadazz-v4/FullShowScenes"
import { labelsFor } from "../tadazz-v4/components"
import type { TadazzV4Data, TadazzV4Scene } from "../tadazz-v4/types"
import { copyFor } from "./messages"
import schoolFilesCss from "./school-files.css?inline"

interface SchoolPlayback {
  paused: boolean
  reducedMotion: boolean
}

const SchoolPlaybackContext = createContext<SchoolPlayback>({
  paused: false,
  reducedMotion: false,
})

export const SchoolFilesPlaybackProvider = SchoolPlaybackContext.Provider

type Copy = ReturnType<typeof copyFor>
const questionScenes = new Set<TadazzV4Scene>([
  "question",
  "question-image",
  "picture-answers",
  "voting-open",
  "countdown",
  "vote-locked",
  "chosen",
  "survey-results",
])

interface NativeParts {
  question?: ReactNode
  answers?: ReactNode
  clock?: ReactNode
  status?: ReactNode
  event?: ReactNode
}

/** The original archive composition surrounds existing native controls. */
function SchoolFrame({
  children,
  slot = "question",
  data,
  paused,
  reducedMotion,
}: {
  children: ReactNode
  slot?: ShowThemeSlotId
  data?: TadazzV4Data
  paused?: boolean
  reducedMotion?: boolean
}) {
  const playback = useContext(SchoolPlaybackContext)
  const theme = useOptionalShowTheme()
  const activeSlot = useThemeVisualSlot() ?? slot
  const visual = theme?.slots[activeSlot]
  const { i18n } = useTranslation()
  const locale = i18n.language || "en"
  const independent = visual?.inheritance === "independent"
  const customBackdrop = Boolean(
    independent ||
    visual?.mediaUrl ||
    visual?.fill ||
    visual?.treatment ||
    data?.backgroundFill ||
    (data?.backgroundUrl &&
      data.backgroundUrl !== "/tadazz-show/school-files/archive-backdrop.png"),
  )

  return (
    <div
      className="sf-original bms-stage"
      lang={locale}
      dir={locale.startsWith("he") ? "rtl" : "ltr"}
      data-original-layout="school-files-original-archive"
      data-school-inheritance={visual?.inheritance ?? "inherited"}
      data-school-custom-backdrop={customBackdrop}
      data-paused={paused ?? data?.scenePaused ?? playback.paused}
      data-reduced-motion={reducedMotion ?? playback.reducedMotion}
    >
      <style data-school-files-original-styles>{schoolFilesCss}</style>
      {children}
    </div>
  )
}

function Brand() {
  return (
    <div className="bms-brand" data-school-brand>
      <b>SCHOOL</b>
      <span>CLASS FILES</span>
    </div>
  )
}

function Folder({
  copy,
  title = "Class Files",
}: {
  copy: Copy
  title?: string
}) {
  return (
    <div className="bms-folder-stack" data-school-original-folder>
      <div className="bms-folder-back" aria-hidden="true" />
      <div className="bms-folder-page" aria-hidden="true" />
      <div className="bms-folder-front">
        <span className="bms-folder-small">{copy.archive}</span>
        <span
          className="bms-folder-stamp"
          data-studio-element="title"
          dir="auto"
        >
          {title}
        </span>
        <span className="bms-folder-small">{copy.secret}</span>
      </div>
      <div className="bms-sticker" aria-hidden="true">
        CLASS
        <br />
        FILES
        <br />✦
      </div>
    </div>
  )
}

function OpeningComposition({
  title,
  subtitle,
  copy,
}: {
  title?: string
  subtitle?: string
  copy: Copy
}) {
  return (
    <section
      className="bms-scene bms-opening"
      aria-label={title || "Class Files"}
    >
      <span className="bms-star bms-star-one" aria-hidden="true">
        ✳
      </span>
      <span className="bms-star bms-star-two" aria-hidden="true">
        ✧
      </span>
      <div className="bms-opening-copy">
        <span className="bms-eyebrow">✦ CLASS FILES EDITION ✦</span>
        <h1>
          <span className="bms-title-small">THE MOST</span>QUIZZICAL
          <span className="bms-title-quiz">QUIZ</span>
          <span className="bms-title-ever">EVER!</span>
        </h1>
        {subtitle ? (
          <p
            className="bms-opening-sub"
            data-studio-element="subtitle"
            dir="auto"
          >
            {subtitle}
          </p>
        ) : (
          <p className="bms-opening-sub">
            {copy.oldMemories} <em>{copy.newCompetition}</em>
          </p>
        )}
        <p className="bms-kicker">
          {copy.readyForArchives} <span aria-hidden="true">✳</span>
        </p>
      </div>
      <Folder copy={copy} title={title || "Class Files"} />
      <span className="bms-scribble" aria-hidden="true" />
    </section>
  )
}

function SchoolTransitionComposition({ children }: { children: ReactNode }) {
  return (
    <section className="bms-scene bms-transition">
      <header className="bms-transition-brand">
        <Brand />
      </header>
      <div className="bms-transition-content">{children}</div>
    </section>
  )
}

/** Native recap, messages and countdowns keep their real children and data. */
export function SchoolFilesNativeFrame({
  children,
  slot,
  transition = false,
}: {
  children: ReactNode
  slot: ShowThemeSlotId
  transition?: boolean
}) {
  return (
    <SchoolFrame slot={slot}>
      {transition ? (
        <SchoolTransitionComposition>{children}</SchoolTransitionComposition>
      ) : (
        <section className="bms-scene bms-personal sf-native-paper">
          <article className="bms-personal-paper">
            <Brand />
            {children}
          </article>
        </section>
      )}
    </SchoolFrame>
  )
}

export function SchoolFilesOpening({
  title,
  subtitle,
  paused,
  reducedMotion,
}: {
  title?: string
  subtitle?: string
  paused?: boolean
  reducedMotion?: boolean
}) {
  const { i18n } = useTranslation()

  return (
    <SchoolFrame slot="opening" paused={paused} reducedMotion={reducedMotion}>
      <OpeningComposition
        title={title}
        subtitle={subtitle}
        copy={copyFor(i18n.language || "en")}
      />
    </SchoolFrame>
  )
}

export function SchoolFilesWinner({
  name,
  score,
  title,
  subtitle,
  paused,
  reducedMotion,
}: {
  name?: string
  score?: number
  title?: string
  subtitle?: string
  paused?: boolean
  reducedMotion?: boolean
}) {
  const { i18n } = useTranslation()
  const copy = copyFor(i18n.language || "en")

  return (
    <SchoolFrame slot="closing" paused={paused} reducedMotion={reducedMotion}>
      <section className="bms-scene bms-finale">
        <div className="bms-confetti" aria-hidden="true">
          {Array.from({ length: 12 }, (_, index) => (
            <i
              key={index}
              style={{ "--confetti-index": index } as CSSProperties}
            />
          ))}
        </div>
        <div className="bms-finale-inner">
          <p className="bms-winner-label">✦ {copy.unforgettable} ✦</p>
          <div className="bms-rosette" aria-hidden="true">
            <svg
              data-school-trophy="true"
              viewBox="0 0 120 120"
              width="78%"
              height="78%"
              focusable="false"
            >
              <path
                d="M33 22H14v12c0 19 13 29 29 29M87 22h19v12c0 19-13 29-29 29"
                fill="none"
                stroke="#e7ac37"
                strokeWidth="8"
                strokeLinecap="round"
              />
              <path
                d="M30 14h60v22c0 23-12 37-30 37S30 59 30 36Z"
                fill="#f7c85d"
                stroke="#a86c1e"
                strokeWidth="3"
              />
              <path
                d="M34 19h15v20c0 15 5 25 11 30-16-1-26-14-26-33Z"
                fill="#fff1af"
              />
              <path
                d="M82 18h5v19c0 20-10 31-24 33 12-8 19-20 19-36Z"
                fill="#dc982c"
              />
              <path
                d="m60 25 5 11 12 1-9 8 3 12-11-6-11 6 3-12-9-8 12-1Z"
                fill="#fff8db"
              />
              <path d="M54 72h12v18h15v8H39v-8h15Z" fill="#d69835" />
              <rect
                x="31"
                y="97"
                width="58"
                height="12"
                rx="4"
                fill="#8c5528"
              />
              <rect x="37" y="99" width="46" height="5" rx="2" fill="#f6cf78" />
            </svg>
          </div>
          <h1 data-studio-element="title" dir="auto">
            {title || (
              <>
                THE MOST <em>QUIZZICAL</em>
                <br />
                OF THEM ALL!
              </>
            )}
          </h1>
          <p
            className="bms-winner-name"
            data-testid="tadazz-winner-name"
            dir="auto"
          >
            {name || copy.thanksForMemories}
          </p>
          {typeof score === "number" && Number.isFinite(score) ? (
            <p
              className="bms-winner-score"
              data-testid="school-files-winner-score"
            >
              {score.toLocaleString(i18n.language)} {copy.points}
            </p>
          ) : null}
          <p
            className="bms-finale-note"
            data-studio-element="subtitle"
            dir="auto"
          >
            {subtitle?.trim() === "Keep the laughter. Take the memories."
              ? copy.yourClassYourMemories
              : subtitle || copy.yourClassYourMemories}
          </p>
        </div>
      </section>
    </SchoolFrame>
  )
}

function QuestionComposition({
  scene,
  data,
  copy,
  parts,
}: {
  scene: TadazzV4Scene
  data: TadazzV4Data
  copy: Copy
  parts: NativeParts
}) {
  const question = data.questionImageText ?? data.question ?? ""
  let questionDensity = "normal"

  if (question.length > 100) {
    questionDensity = "dense"
  } else if (question.length > 66) {
    questionDensity = "medium"
  }

  const answerDensity = data.answers?.some((answer) => answer.title.length > 55)
    ? "dense"
    : "normal"
  const number =
    data.showQuestionNumber !== false && Number.isInteger(data.number)
      ? data.number
      : undefined

  return (
    <section
      className="bms-scene bms-quiz"
      data-question-density={questionDensity}
      data-answer-density={answerDensity}
      data-answer-count={data.answerCount ?? data.answers?.length}
      data-reveal={scene === "survey-results"}
      data-answers-visible={scene !== "question"}
    >
      <header className="bms-quiz-header">
        <Brand />
        <div className="bms-header-meta">
          <span className="bms-file-pill">
            {copy.file}{" "}
            <bdi dir={number === undefined ? "auto" : "ltr"}>
              {number ?? copy.openFile}
              {number && data.totalQuestions ? ` / ${data.totalQuestions}` : ""}
            </bdi>
          </span>
          {parts.clock}
        </div>
      </header>
      <div className="bms-question-grid">
        <article className="bms-question-paper">
          <p className="bms-archive-label">
            {copy.fromArchives} <span aria-hidden="true">✦</span>
          </p>
          {parts.question}
          {number ? (
            <footer className="bms-question-footer">
              <span>Q · {number}</span>
            </footer>
          ) : null}
        </article>
        <div className="bms-answer-region">
          <div className="bms-answers-heading">
            <span>
              {scene === "vote-locked" ? copy.answersLocked : copy.chooseAnswer}
            </span>
            <span className="bms-answer-star" aria-hidden="true">
              ✳
            </span>
          </div>
          {parts.answers}
        </div>
      </div>
      <footer className="bms-quiz-footer">
        {parts.status}
        <span>
          {number && data.totalQuestions
            ? `${copy.file} ${number} ${copy.of} ${data.totalQuestions}`
            : `${copy.oldMemories} ${copy.newCompetition}`}
        </span>
      </footer>
    </section>
  )
}

export function SchoolFilesScene({
  scene,
  data,
  ...parts
}: {
  scene: TadazzV4Scene
  data: TadazzV4Data
} & NativeParts) {
  const { i18n } = useTranslation()
  const copy = copyFor(i18n.language || "en")
  let content: ReactNode = null

  if (questionScenes.has(scene)) {
    content = (
      <QuestionComposition
        scene={scene}
        data={data}
        copy={copy}
        parts={parts}
      />
    )
  } else if (scene === "company-opening" || scene === "grand-opening") {
    content = (
      <OpeningComposition
        title={data.title}
        subtitle={data.subtitle}
        copy={copy}
      />
    )
  } else if (scene === "leaderboard") {
    content = (
      <section className="bms-scene bms-scores">
        <div className="bms-score-left">
          <span className="bms-score-kicker">✦ {copy.classCheckIn}</span>
          <h1>
            {copy.whos}
            <br /> {copy.topOf}
            <br /> <em>{copy.theClass}</em>
          </h1>
          <p>{copy.payingAttention}</p>
          <span className="bms-squiggle" aria-hidden="true">
            ⌁⌁⌁
          </span>
        </div>
        <div className="bms-score-paper">
          {parts.event}
          <p className="bms-score-note">{copy.memoriesMatter}</p>
        </div>
      </section>
    )
  } else if (scene === "interlude") {
    content = (
      <SchoolTransitionComposition>{parts.event}</SchoolTransitionComposition>
    )
  } else if (scene === "z-wipe") {
    content = parts.event
  } else if (isFullShowScene(scene)) {
    // Keep native telephone/directory/story permissions and interactions.
    content = (
      <section
        className="bms-scene bms-native-event full-show-root"
        data-full-show-scene={scene}
      >
        <Brand />
        <FullShowSceneView scene={scene} data={data} />
      </section>
    )
  } else {
    content = (
      <section className="bms-scene bms-personal">
        <article className="bms-personal-paper">
          <Brand />
          {parts.event}
          {!parts.event ? (
            <h1>{data.title || labelsFor(data).upNext}</h1>
          ) : null}
        </article>
      </section>
    )
  }

  return (
    <SchoolFrame slot={themeSlotForStageScene(scene)} data={data}>
      {content}
    </SchoolFrame>
  )
}
