import { useState } from "react"
import { Play } from "lucide-react"

const media = "/tadazz-show/walkthrough"
const video = media + "/tadazz-walkthrough-f5c63898.mp4"
const poster = media + "/tadazz-walkthrough-f5c63898-poster.webp"
const captions = media + "/tadazz-walkthrough-f5c63898-en.vtt"

type Translate = (text: string) => string

/** Optional, shared How it works video; no network media download until requested. */
export function WalkthroughVideo({ t }: { t: Translate }) {
  const [opened, setOpened] = useState(false)
  return (
    <section className="tadazz-walkthrough" aria-label={t("See how it works")}>
      <div className="tadazz-walkthrough-copy">
        <h2>{t("See how it works")}</h2>
        <p>
          {t(
            "Watch the journey from choosing a game to the winner celebration.",
          )}
        </p>
      </div>
      {opened ? (
        <video
          className="tadazz-walkthrough-media"
          controls
          autoPlay
          playsInline
          preload="metadata"
          poster={poster}
          aria-label={t("Tadazz product walkthrough")}
        >
          <source
            src={media + "/tadazz-walkthrough-f5c63898.webm"}
            type="video/webm"
          />
          <source src={video} type="video/mp4" />
          <track kind="captions" src={captions} srcLang="en" label="English" />
          {t("Your browser does not support this video.")}
        </video>
      ) : (
        <button
          type="button"
          className="tadazz-walkthrough-poster"
          onClick={() => setOpened(true)}
          aria-label={t("Play the Tadazz walkthrough")}
        >
          <img src={poster} alt="" loading="lazy" width={1280} height={720} />
          <span className="tadazz-walkthrough-play" aria-hidden="true">
            <Play size={28} fill="currentColor" />
          </span>
          <span className="tadazz-walkthrough-duration">1:26</span>
        </button>
      )}
      <p className="tadazz-walkthrough-note">
        {t(
          "Illustrative walkthrough. Editor and checkout screens may differ from the live interface.",
        )}
      </p>
    </section>
  )
}
