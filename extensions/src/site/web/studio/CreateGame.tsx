import { useEffect } from "react"
import { useSiteText } from "../../locales"
import { MyGames } from "./MyGames"

export function CreateGame({ refresh }: { refresh: () => Promise<unknown> }) {
  const t = useSiteText()
  const importing =
    new URLSearchParams(window.location.search).get("import") === "1"
  useEffect(() => {
    if (!importing) window.location.replace("/manager/quizz")
  }, [importing])
  return importing ? (
    <>
      <h1>{t("Import a game")}</h1>
      <MyGames games={[]} search="" refresh={refresh} importOnly />
    </>
  ) : (
    <p role="status">{t("Please wait…")}</p>
  )
}
