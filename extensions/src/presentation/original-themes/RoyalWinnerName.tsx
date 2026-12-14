import { StageFitText } from "../stage-fit-text"
import {
  useNativeStageCapability,
  useNativeStageLayout,
} from "../tadazz-v4/native-stage-layout"

/** Only the mounted original winner grants the closing portrait capability. */
export function RoyalWinnerName({ name }: { name: string }) {
  useNativeStageCapability("royal-winner")
  const { portrait } = useNativeStageLayout()

  return portrait ? (
    <span
      className="royal-winning-name royal-native-winning-name"
      dir="auto"
      tabIndex={0}
    >
      <span>{name}</span>
    </span>
  ) : (
    <StageFitText
      as="span"
      className="royal-winning-name"
      text={name}
      minFontSize={40}
    />
  )
}
