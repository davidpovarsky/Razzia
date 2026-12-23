import {
  PLATFORM_CURTAIN_LEFT_URL,
  PLATFORM_CURTAIN_RIGHT_URL,
  platformOpeningFrame,
} from "../core/platform-opening"
import { TADAZZ_PRODUCT_LOGO_URL } from "../core/product-branding"
import { TadazzOpening } from "./tadazz-show/TadazzOpening"
import "./platform-opening-ident.css"

const holdFinalFrame = () => undefined

/** The last picture of the opening. Capture it again when the opening changes. */
const OPENING_END_URL = "/tadazz-show/opening/opening-end.webp"

/** The end of the opening stays until the first game screen can be seen. */
export function PlatformOpeningHold({
  done,
  reducedMotion,
}: {
  done: boolean
  reducedMotion: boolean
}) {
  return (
    <div
      className="platform-opening-hold"
      data-testid="platform-opening-hold"
      data-done={done || undefined}
      aria-hidden="true"
    >
      {reducedMotion ? (
        <div className="platform-game-opening__still">
          <img
            className="platform-game-opening__logo"
            src={TADAZZ_PRODUCT_LOGO_URL}
            alt=""
          />
        </div>
      ) : (
        <img
          className="platform-opening-hold__end"
          src={OPENING_END_URL}
          alt=""
          decoding="sync"
        />
      )}
    </div>
  )
}

/** Shared product artwork; the live room or preview owns its clock and audio. */
export function PlatformOpeningIdent({
  elapsedMs,
  paused,
  reducedMotion,
}: {
  elapsedMs: number
  paused: boolean
  reducedMotion: boolean
}) {
  const frame = platformOpeningFrame(
    { stage: "opening", startedAt: 0 },
    elapsedMs,
  )

  return (
    <div className="platform-opening-ident" data-testid="tadazz-platform-ident">
      {reducedMotion ? (
        <div
          className="platform-game-opening__still"
          data-testid="platform-opening-reduced-motion"
        >
          <img
            className="platform-game-opening__logo"
            src={TADAZZ_PRODUCT_LOGO_URL}
            alt="TADAZZ!"
          />
        </div>
      ) : (
        <>
          {/* Loaded now, because it must stand the moment the opening ends. */}
          <img src={OPENING_END_URL} alt="" hidden />
          <TadazzOpening
            elapsedMs={frame.videoElapsedMs}
            paused={paused || !frame.videoVisible}
            onFinished={holdFinalFrame}
          />
          <div
            className="platform-game-opening__curtain platform-game-opening__curtain--left"
            style={{
              transform: "translateX(-" + frame.curtainProgress * 104 + "%)",
            }}
            aria-hidden="true"
          >
            <img src={PLATFORM_CURTAIN_LEFT_URL} alt="" />
          </div>
          <div
            className="platform-game-opening__curtain platform-game-opening__curtain--right"
            style={{
              transform: "translateX(" + frame.curtainProgress * 104 + "%)",
            }}
            aria-hidden="true"
          >
            <img src={PLATFORM_CURTAIN_RIGHT_URL} alt="" />
          </div>
          <div
            className="platform-game-opening__welcome"
            style={{
              opacity: Math.max(0, 1 - frame.curtainProgress * 3),
              visibility: frame.curtainProgress >= 1 ? "hidden" : "visible",
            }}
          >
            <img
              className="platform-game-opening__logo"
              src={TADAZZ_PRODUCT_LOGO_URL}
              alt="TADAZZ!"
            />
          </div>
        </>
      )}
    </div>
  )
}
