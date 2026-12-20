import { useEffect, useId, useRef } from "react"
import { ArrowRight } from "lucide-react"
import { HowItWorksIllustration } from "./HowItWorksIllustrations"
import { WalkthroughVideo } from "./WalkthroughVideo"
import walkthroughStyles from "./walkthrough.css?inline"
import { useSiteText } from "../../locales"
import { SiteLink } from "../shared/SiteLink"
import { faqGroups, type Faq } from "./customer-faq"
import { gameExperienceLabels } from "./game-experience"

const homeSteps = [
  {
    kind: "choose",
    title: "Choose your game",
    copy: "Pick a ready-made game and personalise it for your occasion.",
    browse: true,
  },
  {
    kind: "edit",
    title: "Make it yours",
    copy: "Create an account, then use the game as it is or personalise the questions, names and pictures.",
  },
  {
    kind: "show",
    title: "Let the show begin!",
    copy: "Host from your laptop. Guests call the number on screen and enter the PIN, or scan the QR code. Enjoy the live results together.",
  },
] as const

const detailedSteps = [
  {
    kind: "choose",
    title: "Choose your game",
    copy: "Pick a ready-made game for your occasion or create your own.",
    browse: true,
  },
  {
    kind: "edit",
    title: "Make it yours",
    copy: "Create an account, then use the game as it is or personalise the questions, names and pictures.",
  },
  {
    kind: "show",
    title: "Set up your screen",
    copy: "Open your game on a laptop and connect it to a projector or large screen. Choose a licence if you need one.",
  },
  {
    kind: "join",
    title: "Let the fun begin!",
    copy: "Guests call the displayed number and enter the room PIN, or join with their smartphones. You control the show.",
  },
] as const

function FaqItem({ question, answer, link }: Faq) {
  const t = useSiteText()

  return (
    <details>
      <summary>{t(question)}</summary>
      <p>{t(answer)}</p>
      {link && (
        <p>
          <SiteLink className="text-btn" href={link.href}>
            {t(link.label)}
          </SiteLink>
        </p>
      )}
    </details>
  )
}

const storyChoiceArt = [
  "/tadazz-show/story-20261219/images/r1-q1-a1.webp",
  "/tadazz-show/story-20261219/images/r1-q1-a2.webp",
  "/tadazz-show/story-20261219/images/r1-q1-a3.webp",
  "/tadazz-show/story-20261219/images/r1-q1-a4.webp",
  "/tadazz-show/story-20261219/images/r1-q1-a5.webp",
] as const

function TwoWaysToPlay() {
  const t = useSiteText()
  const headingId = useId()

  return (
    <section className="two-ways-to-play" aria-labelledby={headingId}>
      <h2 className="section-title" id={headingId}>
        {t("Two ways to play")}
      </h2>
      <div className="two-ways-grid">
        <article className="two-ways-card">
          <img
            className="two-ways-visual two-ways-quiz"
            src="/tadazz-show/catalogue-previews/great-guessoff.webp"
            width={800}
            height={450}
            alt=""
            loading="lazy"
          />
          <h3>{t(gameExperienceLabels["quiz-party"])}</h3>
          <p>
            {t(
              "Everyone votes or answers questions using their phone. Watch the live results unfold, discover surprising answers and compete for the winning spot in scored games.",
            )}
          </p>
        </article>
        <article className="two-ways-card">
          <div className="two-ways-visual two-ways-story" aria-hidden="true">
            {storyChoiceArt.map((src) => (
              <img key={src} src={src} alt="" loading="lazy" />
            ))}
          </div>
          <h3>{t(gameExperienceLabels.story)}</h3>
          <p>
            {t(
              "Everyone votes to decide who the characters are, what goes wrong and what happens next. Using the winning choices, your group creates and tells its own hilarious, unpredictable story.",
            )}
          </p>
          <p className="two-ways-story-tagline">
            <em>{t("Same game. A different story every time.")}</em>
          </p>
        </article>
      </div>
    </section>
  )
}

export function HowToPlay({ compact = false }: { compact?: boolean }) {
  const t = useSiteText()
  const faq = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (
      !compact &&
      new URLSearchParams(window.location.search).get("faq") === "1"
    ) {
      const frame = requestAnimationFrame(() => faq.current?.scrollIntoView())

      return () => cancelAnimationFrame(frame)
    }
  }, [compact])

  return (
    <section className="section wrap" aria-label={t("How it works")}>
      {compact && <h2 className="section-title">{t("How it works")}</h2>}
      <style>{walkthroughStyles}</style>
      <p className="customer-steps-intro">
        {t("One laptop. One shared screen. Everyone joins in.")}
      </p>
      <div
        className={`explainer-grid customer-steps illustrated-steps ${
          compact ? "compact-steps" : "detailed-steps"
        }`}
      >
        {(compact ? homeSteps : detailedSteps).map((step, index) => (
          <article className="explain-card illustrated-step" key={step.title}>
            <div className="illustrated-step-visual">
              <span className="illustrated-step-number" aria-hidden="true">
                {String(index + 1).padStart(2, "0")}
              </span>
              <HowItWorksIllustration kind={step.kind} />
            </div>
            <h3>{t(step.title)}</h3>
            <p>{t(step.copy)}</p>
            {"browse" in step && (
              <SiteLink
                className="text-btn illustrated-browse"
                href="/?view=store"
              >
                {t("Browse ready-made games")}
                <ArrowRight
                  className="site-directional-icon"
                  size={16}
                  aria-hidden="true"
                />
              </SiteLink>
            )}
            {compact && index < homeSteps.length - 1 && (
              <ArrowRight
                className="illustrated-step-arrow site-directional-icon"
                aria-hidden="true"
                size={20}
              />
            )}
          </article>
        ))}
      </div>
      {!compact && <TwoWaysToPlay />}
      <WalkthroughVideo t={t} />
      <div className="ux-faq" ref={faq}>
        <h2 className="section-title">{t("Frequently asked questions")}</h2>
        {compact ? (
          <>
            {faqGroups
              .flatMap(({ questions }) => questions)
              .filter((item) => item.homeOrder !== undefined)
              .sort((a, b) => (a.homeOrder ?? 0) - (b.homeOrder ?? 0))
              .map((item) => (
                <FaqItem key={item.question} {...item} />
              ))}
            <SiteLink className="text-btn" href="/?view=how&faq=1">
              {t("View all FAQs")}
            </SiteLink>
          </>
        ) : (
          faqGroups.map(({ title, questions }) => (
            <section key={title}>
              <h3>{t(title)}</h3>
              {questions.map((item) => (
                <FaqItem key={item.question} {...item} />
              ))}
            </section>
          ))
        )}
      </div>
    </section>
  )
}
