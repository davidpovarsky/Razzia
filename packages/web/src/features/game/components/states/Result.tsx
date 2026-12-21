import { playerResultSnapshotReady } from "../../utils/player-presentation"
import Wait from "./Wait"
import { useResultRevealReady } from "../tadazz-show/use-result-reveal-ready"
import type { CommonStatusDataMap } from "@razzia/common/types/game/status"
import { usePlayerStore } from "@razzia/web/features/game/stores/player"
import { useExtensionState } from "@razzia/web/features/game/contexts/extension-state-context"
import { SFX } from "@razzia/web/features/game/utils/constants"
import { useEffect } from "react"
import { NativeRazziaPlayerResult } from "@razzia/extensions/presentation"
import useSound from "use-sound"

interface Props {
  data: CommonStatusDataMap["SHOW_RESULT"]
}

const Result = ({
  data: { correct, message, points, myPoints, rank, aheadOfMe },
}: Props) => {
  const { updatePlayer, presentationMode, gameId } = usePlayerStore()
  const extensionState = useExtensionState()
  const clockReady = useResultRevealReady(extensionState)
  const revealReady =
    clockReady &&
    playerResultSnapshotReady(presentationMode, gameId, extensionState)

  const [sfxResults] = useSound(SFX.RESULTS_SOUND, {
    volume: 0.2,
  })

  useEffect(() => {
    if (!revealReady) {
      return
    }

    updatePlayer(({ player }) => ({ player: { ...player, points: myPoints } }))

    if (!extensionState) {
      sfxResults()
    }
    // oxlint-disable-next-line
  }, [sfxResults, revealReady, myPoints, updatePlayer, extensionState])

  if (!revealReady) {
    return <Wait data={{ text: "game:answerNoted" }} />
  }

  return (
    <NativeRazziaPlayerResult
      data={{ correct, message, points, myPoints, rank, aheadOfMe }}
    />
  )
}

export default Result
