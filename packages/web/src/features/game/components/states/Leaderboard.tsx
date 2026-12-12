import { TeamLeaderboardAdapter } from "../tadazz-show/team-adapters"
import type { ManagerStatusDataMap } from "@razzia/common/types/game/status"
import Fire from "@razzia/web/features/game/components/icons/Fire"
import { AnimatePresence, motion, useSpring, useTransform } from "motion/react"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"

interface Props {
  data: ManagerStatusDataMap["SHOW_LEADERBOARD"]
}

const AnimatedPoints = ({ from, to }: { from: number; to: number }) => {
  const spring = useSpring(from, { stiffness: 1000, damping: 30 })
  const display = useTransform(spring, (value) => Math.round(value))
  const [displayValue, setDisplayValue] = useState(from)

  useEffect(() => {
    spring.set(to)
    const unsubscribe = display.on("change", (latest) => {
      setDisplayValue(latest)
    })

    return unsubscribe
  }, [to, spring, display])

  return <span className="shrink-0">{displayValue}</span>
}

const StreakBadge = ({ streak }: { streak: number }) => {
  const { t } = useTranslation()

  return (
    <AnimatePresence>
      {streak >= 2 && (
        <motion.div
          key="streak"
          initial={{ opacity: 0, scale: 0.5, x: -10 }}
          animate={{ opacity: 1, scale: 1, x: 0 }}
          exit={{ opacity: 0, scale: 0.5, x: -10 }}
          transition={{ type: "spring", stiffness: 400, damping: 20 }}
          role="img"
          aria-label={t("game:streak")}
          className="ml-2 flex shrink-0 items-center gap-1 rounded-full bg-amber-700 p-1"
        >
          <Fire className="size-7" />
        </motion.div>
      )}
    </AnimatePresence>
  )
}

const Leaderboard = ({ data: { oldLeaderboard, leaderboard } }: Props) => {
  const [displayedLeaderboard, setDisplayedLeaderboard] =
    useState(oldLeaderboard)
  const [isAnimating, setIsAnimating] = useState(false)
  const { t } = useTranslation()

  useEffect(() => {
    const timer = setTimeout(() => {
      setIsAnimating(true)
      setDisplayedLeaderboard(leaderboard)
    }, 1600)

    return () => {
      clearTimeout(timer)
    }
  }, [oldLeaderboard, leaderboard])

  const individualLeaderboardView = (
    <div className="flex min-h-0 w-full flex-col gap-1.5 overflow-hidden sm:gap-2">
      <AnimatePresence mode="popLayout">
        {displayedLeaderboard
          .slice(0, 6)
          .map(({ id, username, points, streak }) => (
            <motion.div
              key={id}
              layout
              initial={{ opacity: 0, y: 50 }}
              animate={{
                opacity: 1,
                y: 0,
              }}
              exit={{
                opacity: 0,
                y: 50,
                transition: { duration: 0.2 },
              }}
              transition={{
                layout: {
                  type: "spring",
                  stiffness: 350,
                  damping: 25,
                },
              }}
              className="bg-primary text-primary-foreground flex w-full items-center justify-between gap-3 rounded-xl p-2 text-xl font-bold sm:p-3 sm:text-2xl md:text-3xl"
            >
              <span className="flex min-w-0 flex-1 items-center gap-2 truncate">
                <span className="min-w-0 truncate">{username}</span>
                <StreakBadge streak={streak} />
              </span>
              {isAnimating ? (
                <AnimatedPoints
                  from={oldLeaderboard.find((u) => u.id === id)?.points ?? 0}
                  to={leaderboard.find((u) => u.id === id)?.points ?? 0}
                />
              ) : (
                <span className="shrink-0">{points}</span>
              )}
            </motion.div>
          ))}
      </AnimatePresence>
    </div>
  )

  return (
    <section className="relative mx-auto flex h-full min-h-0 w-full max-w-4xl flex-1 flex-col items-center justify-center overflow-hidden px-2 py-2">
      <h2 className="mb-3 text-3xl font-bold text-white sm:mb-6 sm:text-4xl md:text-5xl">
        {t("game:leaderboard")}
      </h2>
      <TeamLeaderboardAdapter players={leaderboard}>
        {individualLeaderboardView}
      </TeamLeaderboardAdapter>
    </section>
  )
}

export default Leaderboard
