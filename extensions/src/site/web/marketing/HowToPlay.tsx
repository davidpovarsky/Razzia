import { CircleHelp, Laptop, Monitor, Phone } from "lucide-react"
import { hasManagerSession } from "../../adapters/client"
import { useSiteText } from "../../locales"
import { SiteLink } from "../shared/SiteLink"

export function HowToPlay({ compact = false }: { compact?: boolean }) {
  const t = useSiteText()
  const steps = [
    {
      Icon: Laptop,
      title: "Choose your game",
      copy: "Pick a ready-made game or create your own.",
    },
    {
      Icon: Monitor,
      title: "Show it to everyone",
      copy: "Display the game on a projector. You control it from your computer.",
    },
    {
      Icon: Phone,
      title: "Call in and play",
      copy: "Players call the number on screen from a regular phone to join and answer — or scan the QR code with a smartphone.",
    },
  ]
  const faqs = [
    {
      title: "Can people play without smartphones?",
      copy: "Yes! Players can call the number on the screen from a regular phone to join and answer. Anyone with a smartphone can scan the QR code instead. Players don’t need an account.",
    },
    {
      title: "Can I change a ready-made game?",
      copy: "Yes. Choose a ready-made game and click “Use this game” to make your own copy. You can change the questions without affecting the original.",
      link: "Browse ready-made games",
      href: "/?view=store",
    },
    {
      title: "Can I practise before the event?",
      copy: "Yes. Open your game in My Games and select “Preview” to try it out before the real event.",
      link: "My Games",
      href: "/studio/games",
    },
    {
      title: "What do I need to host a game?",
      copy: "A computer, projector and internet connection. Players can join using ordinary phones; smartphones aren’t necessary. Make sure your game allows enough players for your event.",
      link: "Pricing",
      href: "/?view=pricing",
    },
    {
      title: "How do I create my own game?",
      copy: "Click “Create a game”, add your questions and answers, then save it.",
      link: "Create a game",
      href: hasManagerSession()
        ? "/studio/create"
        : "/signup?returnTo=%2Fstudio%2Fcreate",
    },
  ]
  return (
    <section className="section wrap" aria-label={t("How it works")}>
      {compact && <h2 className="section-title">{t("How it works")}</h2>}
      <div className="explainer-grid">
        {steps.map(({ Icon, title, copy }) => (
          <article className="explain-card" key={title}>
            <Icon size={36} aria-hidden="true" />
            <h3>{t(title)}</h3>
            <p>{t(copy)}</p>
          </article>
        ))}
      </div>
      <div className="ux-faq">
        {faqs.map(({ title, copy, link, href }) => (
          <details key={title}>
            <summary>
              <CircleHelp size={18} aria-hidden="true" />
              <span>{t(title)}</span>
            </summary>
            <p>{t(copy)}</p>
            {link && href && (
              <p>
                <SiteLink className="text-btn" href={href}>
                  {t(link)}
                </SiteLink>
              </p>
            )}
          </details>
        ))}
      </div>
    </section>
  )
}
