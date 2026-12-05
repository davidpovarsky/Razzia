import { useEffect, useRef } from "react"
import { Laptop, Monitor, PencilLine, Phone } from "lucide-react"
import { useSiteText } from "../../locales"
import { SiteLink } from "../shared/SiteLink"
import { faqGroups, type Faq } from "./customer-faq"

const steps = [
  {
    Icon: Laptop,
    title: "Choose your game",
    copy: "Pick a ready-made game for your occasion or create your own.",
    browse: true,
  },
  {
    Icon: PencilLine,
    title: "Make it yours",
    copy: "Personalize the questions, names and pictures.",
  },
  {
    Icon: Monitor,
    title: "Set up your screen",
    copy: "Open your game on a laptop and connect it to a projector or large screen.",
  },
  {
    Icon: Phone,
    title: "Let the fun begin!",
    copy: "Guests call the displayed number and enter the room PIN, or join with their smartphones. You control the show.",
  },
]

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
      <div className="explainer-grid customer-steps">
        {steps.map(({ Icon, title, copy, browse }) => (
          <article className="explain-card" key={title}>
            <Icon size={36} aria-hidden="true" />
            <h3>{t(title)}</h3>
            <p>{t(copy)}</p>
            {browse && (
              <SiteLink className="text-btn" href="/?view=store">
                {t("Browse ready-made games")}
              </SiteLink>
            )}
          </article>
        ))}
      </div>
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
