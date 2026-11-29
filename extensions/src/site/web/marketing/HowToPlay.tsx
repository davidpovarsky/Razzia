import { Laptop, Monitor, Smartphone } from "lucide-react"
import { useSiteText } from "../../locales"

export function HowToPlay({ compact = false }: { compact?: boolean }) {
  const t = useSiteText()
  const steps = [
    {
      Icon: Laptop,
      title: "1. Choose and prepare",
      copy: "Pick a ready-made game or create your own. Rehearse on your computer before opening a waiting room.",
    },
    {
      Icon: Monitor,
      title: "2. Share the big screen",
      copy: "Show the stage on a projector or TV. Keep the host controls on your computer and lead the pace.",
    },
    {
      Icon: Smartphone,
      title: "3. Let everyone join",
      copy: "Players enter the game code or scan its QR link on their phones. Start when everyone is ready.",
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
      {!compact && (
        <div className="ux-faq">
          {[
            [
              "Do players need an account?",
              "Players use the join code or QR link. The host signs in to manage and host games.",
            ],
            [
              "Can I change a ready-made game?",
              "Yes. Use this game creates an editable copy in My Games. The original stays in the collection.",
            ],
            [
              "Can I practise before the event?",
              "Use Preview to rehearse and test your screen and sound. No live room or licence is used.",
            ],
            [
              "What do I need to host?",
              "A computer for the host, a shared screen and an internet connection. Check your licence and player capacity before your event.",
            ],
          ].map(([title, copy]) => (
            <details key={title}>
              <summary>{t(title)}</summary>
              <p>{t(copy)}</p>
            </details>
          ))}
        </div>
      )}
    </section>
  )
}
