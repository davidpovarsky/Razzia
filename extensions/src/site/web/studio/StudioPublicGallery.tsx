import { useMemo, useState } from "react"
import { useRouterState } from "@tanstack/react-router"
import { ReadyMadeGames } from "../marketing/ReadyMadeGames"
import { gameExperienceFilter } from "../marketing/game-experience"
import { createPublicPreviewProvider } from "../../components/game-preview/public-provider"
import { InlineGamePreviewBoundary } from "../../components/game-preview/boundary"
import catalogueStyles from "../marketing/catalogue.css?inline"
import { siteRequest } from "../../adapters/client"
import { useSiteText } from "../../locales"

export function StudioPublicGallery({ search }: { search: string }) {
  const t = useSiteText()
  const experience = useRouterState({
    select: (state) =>
      gameExperienceFilter(
        new URLSearchParams(state.location.searchStr).get("experience"),
      ),
  })
  const provider = useMemo(createPublicPreviewProvider, [])
  const [installing, setInstalling] = useState<string | null>(null)
  const [error, setError] = useState("")
  const customise = async (id: string) => {
    if (installing) {
      return
    }

    setInstalling(id)
    setError("")

    try {
      const result = await siteRequest<{ quizzId: string }>(
        `/api/extensions/catalogue/${encodeURIComponent(id)}/install`,
        { method: "POST", body: "{}", signal: AbortSignal.timeout(30_000) },
      )

      if (!/^[A-Za-z0-9_-]+$/u.test(result.quizzId)) {
        throw new Error("Invalid quiz")
      }

      window.location.assign(
        `/manager/quizz/${encodeURIComponent(result.quizzId)}`,
      )
    } catch {
      setError(t("We could not add this game. Please try again."))
    } finally {
      setInstalling(null)
    }
  }

  return (
    <InlineGamePreviewBoundary
      enabled
      isolate
      routeKey="studio-public-gallery"
      provider={provider}
    >
      <style>{catalogueStyles}</style>
      <div className="pagehead">
        <h1>{t("Ready-made games")}</h1>
      </div>
      {error && (
        <p role="alert" className="catalogue-player-error">
          {error}
        </p>
      )}
      <ReadyMadeGames
        key={experience}
        search={search}
        initialExperience={experience}
        installing={installing}
        open={(game) =>
          window.location.assign(
            `/?view=product&game=${encodeURIComponent(game.id)}`,
          )
        }
        preview={(game) =>
          window.location.assign(
            `/?view=preview&game=${encodeURIComponent(game.id)}`,
          )
        }
        useGame={(game) => void customise(game.id)}
      />
    </InlineGamePreviewBoundary>
  )
}
