import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
  type PropsWithChildren,
  type ReactNode,
} from "react"
import { motion } from "motion/react"
import {
  PLATFORM_CLOSING_DURATION_MS,
  PLATFORM_CURTAIN_LEFT_URL,
  PLATFORM_CURTAIN_RIGHT_URL,
  platformClosingFrame,
} from "../core/platform-opening"
import { TADAZZ_PRODUCT_LOGO_URL } from "../core/product-branding"

const PlatformClosingContext = createContext({
  ownsCurtain: false,
  closed: false,
  signatureClosing: false,
  preludeActive: false,
})

export const usePlatformClosingState = () => useContext(PlatformClosingContext)

/** Standalone scene/editor previews keep their authored curtain choreography. */
export const usePlatformClosingOwner = () =>
  usePlatformClosingState().ownsCurtain

export function PlatformClosingBoundary({
  children,
  elapsedMs,
  reducedMotion = false,
  suppressAuthoredCurtain = false,
  prelude,
}: PropsWithChildren<{
  /** A null value means an ordinary scene; a number means the product owns the curtain. */

  elapsedMs: number | null
  reducedMotion?: boolean
  suppressAuthoredCurtain?: boolean
  prelude?: ReactNode
}>) {
  const frame = elapsedMs === null ? null : platformClosingFrame(elapsedMs)
  const ownsCurtain = elapsedMs !== null || suppressAuthoredCurtain
  const closed = frame?.closed ?? false
  const signatureClosing = Boolean(
    frame && (frame.curtainProgress > 0 || closed),
  )
  const preludeActive =
    frame !== null && !closed && !reducedMotion && Boolean(prelude)
  const state = useMemo(
    () => ({ ownsCurtain, closed, signatureClosing, preludeActive }),
    [ownsCurtain, closed, signatureClosing, preludeActive],
  )
  const getCurtainProgress = () => {
    if (frame) {
      if (reducedMotion) {
        return Number(frame.closed)
      }

      return frame.curtainProgress
    }

    return 0
  }

  const progress = getCurtainProgress()
  const curtainStyle: CSSProperties = {
    position: "absolute",
    top: "-1.388889%",
    height: "102.777778%",
    width: "52.604167%",
    maxWidth: "none",
    objectFit: "cover",
  }

  const getClosingStage = () => {
    if (frame) {
      if (frame.closed) {
        return "closed"
      }

      return "closing"
    }

    return "inactive"
  }

  return (
    <PlatformClosingContext.Provider value={state}>
      <div
        className="relative h-full w-full overflow-hidden"
        data-testid="platform-closing-boundary"
        data-closing-stage={getClosingStage()}
      >
        {children}
        {preludeActive && (
          <div
            className="pointer-events-none absolute inset-0 z-30"
            aria-hidden="true"
          >
            {prelude}
          </div>
        )}
        {frame && (
          <div
            className="pointer-events-none absolute inset-0 z-40 overflow-hidden"
            data-testid="platform-game-closing"
            data-elapsed-ms={Math.round(elapsedMs ?? 0)}
            data-curtain-progress={progress}
            style={{ backgroundColor: frame.closed ? "#2d1046" : undefined }}
          >
            <img
              src={PLATFORM_CURTAIN_LEFT_URL}
              alt=""
              draggable={false}
              style={{
                ...curtainStyle,
                left: 0,
                transform: `translateX(${-102.970297 * (1 - progress)}%)`,
              }}
            />
            <img
              src={PLATFORM_CURTAIN_RIGHT_URL}
              alt=""
              draggable={false}
              style={{
                ...curtainStyle,
                right: 0,
                transform: `translateX(${102.970297 * (1 - progress)}%)`,
              }}
            />
            {frame.closed && (
              <motion.div
                className="absolute inset-0 flex flex-col items-center justify-center gap-[2.5%] px-[8%] text-center text-white"
                initial={reducedMotion ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: reducedMotion ? 0 : 0.55 }}
                data-testid="platform-closing-contact"
                dir="ltr"
              >
                <img
                  src={TADAZZ_PRODUCT_LOGO_URL}
                  alt=""
                  className="w-[24%] max-w-56 object-contain"
                  draggable={false}
                />
                <p className="text-[clamp(1.5rem,6vw,5rem)] leading-none font-bold text-[#ffd35b]">
                  tadazz.com
                </p>
                <p className="text-[clamp(0.75rem,2vw,1.75rem)] font-medium">
                  Email us for your next gameshow: hello@tadazz.com
                </p>
              </motion.div>
            )}
          </div>
        )}
      </div>
    </PlatformClosingContext.Provider>
  )
}

/** Locally timed presentation playback for previews and games without a room clock. */
export function PlatformClosingPlayback({
  startedAt,
  reducedMotion,
  children,
}: PropsWithChildren<{ startedAt: number | null; reducedMotion?: boolean }>) {
  const [now, setNow] = useState(Date.now)

  useEffect(() => {
    if (startedAt === null) {
      return
    }

    let animation = 0
    const tick = () => {
      const time = Date.now()
      setNow(time)

      if (time - startedAt < PLATFORM_CLOSING_DURATION_MS) {
        animation = requestAnimationFrame(tick)
      }
    }
    animation = requestAnimationFrame(tick)

    return () => cancelAnimationFrame(animation)
  }, [startedAt])

  return (
    <PlatformClosingBoundary
      elapsedMs={startedAt === null ? null : Math.max(0, now - startedAt)}
      reducedMotion={reducedMotion}
    >
      {children}
    </PlatformClosingBoundary>
  )
}
