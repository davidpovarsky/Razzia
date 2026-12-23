import clsx from "clsx"
import type { CommonStatusDataMap } from "@razzia/common/types/game/status"
import { usePlayerStore } from "@razzia/web/features/game/stores/player"
import { PLAYER_TEXT_PLATE } from "@razzia/web/features/game/utils/player-text-plate"
import { useTranslation } from "react-i18next"

interface Props {
  data: CommonStatusDataMap["FINISHED"]
}

const PlayerFinished = ({ data: { rank, subject } }: Props) => {
  const { player } = usePlayerStore()
  const { t } = useTranslation()

  return (
    <div className="flex h-full flex-1 flex-col items-center justify-center gap-4 px-4">
      <div
        className={clsx(PLAYER_TEXT_PLATE, "flex flex-col gap-4 text-center")}
      >
        <p className="text-4xl font-bold md:text-5xl">{subject}</p>

        <p className="text-3xl font-bold md:text-4xl">
          {typeof rank === "number"
            ? t("game:rank", { count: rank, ordinal: true })
            : "—"}
        </p>

        <p className="text-2xl font-bold">{player?.points ?? 0} pts</p>
      </div>
    </div>
  )
}

export default PlayerFinished
