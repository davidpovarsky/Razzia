import { Button as TadazzButton } from "@razzia/extensions/platform-ui"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { Pause, Play } from "lucide-react"
import { HomepageGoldTrophy } from "./HomepageGoldTrophy"
import styles from "./homepage-show-preview.css?inline"
import { useSiteText } from "../../locales"

const answers = [
  "The toddler who got dressed over their pyjamas",
  "The one looking for the phone in their hand",
  "The person who went back in “for one second”",
  "The one shouting “WE’RE LATE!” from the shower",
] as const

const players = [
  { rank: "1st", name: "Sarah Cohen", score: 1250 },
  { rank: "2nd", name: "David Levy", score: 1180 },
  { rank: "3rd", name: "Rachel Green", score: 940 },
] as const

const LOOP_MS = 20_000
const formatScore = (score: number) =>
  new Intl.NumberFormat("en-GB").format(score)

export function homepagePreviewPhase(ms: number) {
  const t = ((ms % LOOP_MS) + LOOP_MS) % LOOP_MS

  if (t < 4000) {
    return "question"
  }

  if (t < 8000) {
    return "timer"
  }

  if (t < 10000) {
    return "answer"
  }

  if (t < 14000) {
    return "leaderboard"
  }

  return "winner"
}

/** Measure the real card/text box, rather than guessing font size from string length. */
function FitText({
  children,
  limit = 72,
  scale = 1,
  className = "",
}: {
  children: string
  limit?: number
  scale?: number
  className?: string
}) {
  const box = useRef<HTMLDivElement>(null)
  const text = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const container = box.current
    const span = text.current

    if (!container || !span) {
      return
    }

    let cancelled = false
    const fit = () => {
      if (cancelled || !container.clientWidth || !container.clientHeight) {
        return
      }

      let low = 10
      let high = Math.min(limit, Math.max(10, container.clientHeight))
      for (let i = 0; i < 10; i += 1) {
        const candidate = (low + high) / 2
        span.style.fontSize = `${candidate}px`

        if (
          span.scrollHeight <= container.clientHeight &&
          span.scrollWidth <= container.clientWidth
        ) {
          low = candidate
        } else {
          high = candidate
        }
      }
      span.style.fontSize = `${Math.max(10, Math.floor(low * scale))}px`
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(container)
    window.addEventListener("resize", fit)
    const fontSource: { fonts?: FontFaceSet } = document

    void fontSource.fonts?.ready.then(fit)

    return () => {
      cancelled = true
      observer.disconnect()
      window.removeEventListener("resize", fit)
    }
  }, [children, limit, scale])

  return (
    <div ref={box} className={`homepage-show-fit ${className}`}>
      <span ref={text}>{children}</span>
    </div>
  )
}

export function HomepageShowPreview() {
  const t = useSiteText()
  const [elapsed, setElapsed] = useState(0)
  const [paused, setPaused] = useState(
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  )
  const phase = homepagePreviewPhase(elapsed)
  const leaderboard = phase === "leaderboard"
  const winner = phase === "winner"
  const revealed = phase === "answer"
  const countdown =
    phase === "timer" ? Math.max(1, Math.ceil((8000 - elapsed) / 1000)) : 0
  const scoreProgress = Math.max(0, Math.min(1, (elapsed - 10000) / 1500))
  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)")
    const update = () => {
      if (motion.matches) {
        setPaused(true)
      }
    }
    motion.addEventListener("change", update)

    return () => motion.removeEventListener("change", update)
  }, [])
  useEffect(() => {
    if (paused) {
      return
    }

    let last = performance.now()
    const timer = window.setInterval(() => {
      const now = performance.now()
      const delta = now - last
      last = now

      if (!document.hidden) {
        setElapsed((value) => (value + Math.min(delta, 250)) % LOOP_MS)
      }
    }, 80)

    return () => window.clearInterval(timer)
  }, [paused])

  return (
    <section
      className="homepage-show-preview"
      data-phase={phase}
      data-paused={paused}
      aria-label={t("Animated Tadazz gameshow preview")}
    >
      <style>{styles}</style>
      <TadazzButton
        variant="unstyled"
        classNameContent="contents"
        type="button"
        className="homepage-show-pause"
        onClick={() => setPaused((value) => !value)}
        aria-label={t(
          paused ? "Play gameshow preview" : "Pause gameshow preview",
        )}
        aria-pressed={paused}
      >
        {paused ? <Play aria-hidden="true" /> : <Pause aria-hidden="true" />}
      </TadazzButton>
      <div className="homepage-show-beams" aria-hidden="true" />
      {!leaderboard && !winner && (
        <div
          className="homepage-show-scene homepage-show-question"
          key="question"
        >
          <div className="homepage-show-question-top">
            <FitText limit={55}>
              {t("The whole family is leaving. Who’s holding everyone up?")}
            </FitText>
            {(phase === "timer" || revealed) && (
              <div
                className="homepage-show-timer"
                aria-label={
                  revealed
                    ? t("Time is up")
                    : t("{count} seconds remaining").replace(
                        "{count}",
                        String(countdown),
                      )
                }
              >
                <svg viewBox="0 0 100 100" aria-hidden="true">
                  <circle
                    cx="50"
                    cy="50"
                    r="43"
                    fill="none"
                    stroke="currentColor"
                    opacity=".25"
                    strokeWidth="7"
                  />
                  <circle
                    cx="50"
                    cy="50"
                    r="43"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="7"
                    pathLength="100"
                    strokeDasharray={
                      revealed ? "0 100" : `${(8000 - elapsed) / 40} 100`
                    }
                    strokeLinecap="round"
                    transform="rotate(-90 50 50)"
                  />
                </svg>
                <strong>{countdown}</strong>
              </div>
            )}
          </div>
          <div className="homepage-show-answers">
            {answers.map((answer, index) => {
              let answerStateClass = ""

              if (revealed) {
                answerStateClass = index === 3 ? " is-correct" : " is-dimmed"
              }

              return (
                <div
                  key={answer}
                  className={`homepage-show-card${answerStateClass}`}
                  style={{ animationDelay: `${index * 75}ms` }}
                >
                  <strong className="homepage-show-number">0{index + 1}</strong>
                  <FitText limit={54} scale={0.86}>
                    {t(answer)}
                  </FitText>
                </div>
              )
            })}
          </div>
        </div>
      )}
      {leaderboard && (
        <div
          className="homepage-show-scene homepage-show-leaderboard"
          key="leaderboard"
        >
          <FitText className="homepage-show-heading" limit={70}>
            {t("LEADERBOARD")}
          </FitText>
          <div className="homepage-show-ranking">
            {players.map(({ rank, name, score }, index) => (
              <div
                key={rank}
                className={
                  index === 0
                    ? "homepage-show-row is-first"
                    : "homepage-show-row"
                }
              >
                <strong>{t(rank)}</strong>
                <FitText limit={42}>{t(name)}</FitText>
                <div className="homepage-show-score">
                  <strong>
                    {formatScore(Math.round(score * scoreProgress))}
                  </strong>
                  <small>{t("POINTS")}</small>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      {winner && (
        <div className="homepage-show-scene homepage-show-winner" key="winner">
          <div className="homepage-show-confetti" aria-hidden="true">
            {Array.from({ length: 28 }, (_, i) => (
              <i
                key={i}
                style={{
                  left: `${(i * 37 + 9) % 100}%`,
                  background: ["#f7d66b", "#a677ff", "#e5ff37", "#59b8ff"][
                    i % 4
                  ],
                  animationDelay: `${(i % 8) * 0.12}s`,
                  animationDuration: `${2.3 + (i % 5) * 0.3}s`,
                }}
              />
            ))}
          </div>
          <FitText className="homepage-show-winner-intro" limit={44}>
            {t("AND THE WINNER IS…")}
          </FitText>
          <HomepageGoldTrophy paused={paused} />
          <FitText className="homepage-show-winner-name" limit={100}>
            {`${t(players[0].name).toUpperCase()}!`}
          </FitText>
          <FitText className="homepage-show-winner-points" limit={52}>
            {`${formatScore(players[0].score)} ${t("POINTS")}`}
          </FitText>
        </div>
      )}
    </section>
  )
}
