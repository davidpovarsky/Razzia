import type { PlayerStatusDataMap } from "@razzia/common/types/game/status"
import Loader from "@razzia/web/components/Loader"
import { useTranslation } from "react-i18next"

interface Props {
  data: PlayerStatusDataMap["WAIT"]
}

const Wait = ({ data: { text } }: Props) => {
  const { t } = useTranslation()

  return (
    <section className="relative mx-auto flex w-full max-w-7xl flex-1 flex-col items-center justify-center">
      {/* The theme picture runs behind this text: white on a light stage or
          across a painted object cannot be read without a plate. */}
      <div className="flex max-w-full flex-col items-center rounded-3xl bg-black/75 px-8 py-6 text-white">
        <Loader className="h-24" />
        <h2 className="mt-4 text-center text-3xl font-bold md:text-4xl lg:text-5xl">
          {t(text)}
        </h2>
      </div>
    </section>
  )
}

export default Wait
