import { useRouterState } from "@tanstack/react-router"
import { useEffect } from "react"
import Loader from "@razzia/web/components/Loader"
import { useSiteText } from "../../locales"
import { SiteLink } from "../shared/SiteLink"
import { MyGames } from "./MyGames"
import { GameExperienceLinks } from "../marketing/GameExperienceLinks"

export function CreateGame({ refresh }: { refresh: () => Promise<unknown> }) {
  const t = useSiteText()
  const importing = useRouterState({
    select: (state) => {
      const search: unknown = state.location.search
      const importMode =
        typeof search === "object" && search !== null && "import" in search
          ? search.import
          : undefined

      return importMode === 1 || importMode === "1"
    },
  })

  const staffTemplate = useRouterState({
    select: (state) => {
      const search: unknown = state.location.search

      return (
        typeof search === "object" &&
        search !== null &&
        "template" in search &&
        search.template === "staff-party"
      )
    },
  })

  useEffect(() => {
    if (staffTemplate) {
      window.location.replace("/?view=product&game=staff-party&intent=edit")
    }
  }, [staffTemplate])

  if (staffTemplate) {
    return <Loader />
  }

  if (importing) {
    return (
      <>
        <h1>{t("Import questions")}</h1>
        <p>
          {t(
            "Download the Excel example, keep its column headings, then upload your completed workbook. You can review and edit the questions before hosting.",
          )}
        </p>
        <MyGames games={[]} search="" refresh={refresh} importOnly />
      </>
    )
  }

  return (
    <>
      <h1>{t("Create a game")}</h1>
      <div className="games-grid">
        <article className="editor-panel">
          <h2>{t("Use a ready-made game")}</h2>
          <p>{t("The easiest way to get started.")}</p>
          <SiteLink primary className="btn" href="/studio/explore">
            {t("Browse ready-made games")}
          </SiteLink>
          <GameExperienceLinks destination="studio" />
        </article>
        <article className="editor-panel">
          <h2>{t("Create your own game")}</h2>
          <p>{t("Write your own questions and choose a design.")}</p>
          <SiteLink className="btn ghost" href="/manager/quizz">
            {t("Start with a blank game")}
          </SiteLink>
        </article>
        <article className="editor-panel">
          <h2>{t("Import questions")}</h2>
          <p>{t("Upload an existing spreadsheet.")}</p>
          <SiteLink className="btn ghost" href="/studio/create?import=1">
            {t("Import a spreadsheet")}
          </SiteLink>
        </article>
      </div>
    </>
  )
}
