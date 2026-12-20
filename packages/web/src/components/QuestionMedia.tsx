import { MEDIA_TYPES } from "@razzia/common/constants"
import type { QuestionMedia as QuestionMediaType } from "@razzia/common/types/game"
import type { QuestionReveal } from "@razzia/extensions/core"
import { RevealMedia } from "@razzia/extensions/media"

interface Props {
  media?: QuestionMediaType
  alt?: string
  autoPlay?: boolean
  loopVideo?: boolean
  reveal?: QuestionReveal
  serverStartedAt?: number
  currentEpoch?: number
  isManager?: boolean
  isManuallyRevealed?: boolean
  controlledTimeMs?: number
}

const QuestionMedia = ({
  media,
  alt = "",
  autoPlay = true,
  loopVideo = false,
  reveal,
  serverStartedAt,
  currentEpoch,
  isManager,
  isManuallyRevealed,
  controlledTimeMs,
}: Props) => {
  if (media?.type === MEDIA_TYPES.IMAGE) {
    if (reveal && reveal.effect !== "none") {
      return (
        <RevealMedia
          src={media.url}
          alt={alt}
          reveal={reveal}
          serverStartedAt={serverStartedAt}
          currentEpoch={currentEpoch}
          isManager={isManager}
          isManuallyRevealed={isManuallyRevealed}
          controlledTimeMs={controlledTimeMs}
        />
      )
    }

    return (
      <img
        data-studio-element="media"
        alt={alt}
        src={media.url}
        className="max-h-36 w-auto max-w-full rounded-md object-contain sm:max-h-56 md:max-h-72"
      />
    )
  }

  if (media?.type === MEDIA_TYPES.VIDEO) {
    return (
      <video
        data-studio-element="media"
        className="m-1 aspect-video max-h-36 w-auto max-w-full rounded-md object-contain px-2 sm:m-2 sm:max-h-56 md:max-h-72"
        src={media.url}
        autoPlay={autoPlay}
        loop={loopVideo}
        controls
      />
    )
  }

  if (media?.type === MEDIA_TYPES.AUDIO) {
    return (
      <audio
        data-studio-element="media"
        className="m-1 w-full max-w-md rounded-md sm:m-2"
        src={media.url}
        autoPlay={autoPlay}
        controls
      />
    )
  }

  return null
}

export default QuestionMedia
