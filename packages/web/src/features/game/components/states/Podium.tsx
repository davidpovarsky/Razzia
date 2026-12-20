import type { ManagerStatusDataMap } from "@razzia/common/types/game/status"
import { SFX } from "@razzia/web/features/game/utils/constants"
import { WinnerConfetti, WinnerTrophy } from "@razzia/extensions/presentation"
import clsx from "clsx"
import { useEffect, useState } from "react"
import useSound from "use-sound"

interface Props {
  data: ManagerStatusDataMap["FINISHED"]
}

const SUSPENSE_MIN_PLAYERS = 3
const SUSPENSE_SPOTLIGHT_STEP = 3

const usePodiumAnimation = (topLength: number, scored: boolean) => {
  const hasSuspense = scored && topLength >= SUSPENSE_MIN_PLAYERS
  const [apparition, setApparition] = useState(() => (hasSuspense ? 0 : 4))

  const [sfxtThree] = useSound(SFX.PODIUM.THREE, { volume: 0.1 })
  const [sfxSecond] = useSound(SFX.PODIUM.SECOND, { volume: 0.1 })
  const [sfxRool, { stop: sfxRoolStop }] = useSound(SFX.PODIUM.SNEAR_ROOL, {
    volume: 0.1,
  })
  const [sfxFirst] = useSound(SFX.PODIUM.FIRST, { volume: 0.1 })

  useEffect(() => {
    const actions: Partial<Record<number, () => void>> = {
      4: () => {
        sfxRoolStop()
        sfxFirst()
      },
      3: sfxRool,
      2: sfxSecond,
      1: sfxtThree,
    }

    if (scored) {
      actions[apparition]?.()
    }
  }, [apparition, scored, sfxFirst, sfxSecond, sfxtThree, sfxRool, sfxRoolStop])

  useEffect(() => {
    if (!scored || apparition >= 4) {
      return
    }

    const interval = setInterval(() => {
      setApparition((value) => value + 1)
    }, 2000)

    return () => clearInterval(interval)
  }, [apparition, scored, topLength])

  return { apparition, hasSuspense }
}

const medalColor = [
  {
    background: "bg-yellow-500",
    border: "border-yellow-600",
  },
  {
    background: "bg-gray-400",
    border: "border-gray-200",
  },
  {
    background: "bg-amber-700",
    border: "border-amber-800",
  },
]

const Medal = ({ rank }: { rank: number }) => {
  const color = medalColor[rank - 1]

  return (
    <div
      className={clsx(
        "relative flex aspect-square size-20 items-center justify-center overflow-hidden rounded-full border-8 text-5xl font-extrabold text-white drop-shadow-sm md:size-26 md:border-10 md:text-6xl",
        color.background,
        color.border,
      )}
    >
      <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-full">
        <div className="absolute top-[30%] left-1/2 h-6 w-[160%] -translate-x-1/2 -rotate-40 bg-white/25" />
        <div className="absolute top-[70%] left-1/2 h-3 w-[160%] -translate-x-1/2 -rotate-40 bg-white/25" />
      </div>
      <p
        className="relative z-10"
        style={{ textShadow: "2px 2px rgba(0,0,0, 0.25)" }}
      >
        {rank}
      </p>
    </div>
  )
}

const Podium = ({ data: { subject, top } }: Props) => {

  const first = top[0]
  const scored = first !== undefined && first.points > 0
  const { apparition, hasSuspense } = usePodiumAnimation(top.length, scored)
  const winningNames = top
    .filter((entry) => entry.points === first?.points)
    .map((entry) => entry.username)
    .join(" & ")
  const winnerVisible = scored && apparition >= 4

  if (!first || !scored) {
    return (
      <section className="flex h-full flex-col items-center justify-center gap-4 text-white">
        <h2 className="text-center text-3xl font-bold">{subject}</h2>
        <ul className="space-y-2 text-center text-xl">
          {top.map((entry, index) => (
            <li key={index}>
              {entry.username} · {entry.points}
            </li>
          ))}
        </ul>
      </section>
    )
  }

  return (
    <>
      {hasSuspense && apparition >= SUSPENSE_SPOTLIGHT_STEP && (
        <div className="pointer-events-none absolute inset-0 w-full overflow-hidden">
          <div className="spotlight"></div>
        </div>
      )}
      <section className="relative mx-auto flex h-full min-h-0 w-full max-w-7xl flex-1 flex-col items-center justify-between overflow-hidden px-2">
        <h2 className="anim-show line-clamp-2 text-center text-2xl font-bold text-white sm:text-3xl md:text-4xl lg:text-5xl">
          {subject}
        </h2>

        {winnerVisible && <WinnerConfetti />}
        <div className="relative z-10 flex h-[34%] min-h-0 w-full items-center justify-center">
          {winnerVisible && <WinnerTrophy className="!h-full !w-full" />}
        </div>

        <div
          style={{ gridTemplateColumns: `repeat(${top.length}, 1fr)` }}
          className={`grid min-h-0 w-full max-w-200 flex-1 items-end justify-center justify-self-end overflow-hidden`}
        >
          {top[1] && (
            <div
              className={clsx(
                "z-20 flex h-[50%] w-full translate-y-full flex-col items-center justify-center gap-3 opacity-0 transition-all",
                { "translate-y-0! opacity-100": apparition >= 2 },
              )}
            >
              <p
                className={clsx(
                  "overflow-visible text-center text-2xl font-bold whitespace-nowrap text-white md:text-4xl",
                  {
                    "anim-balanced": apparition >= 4,
                  },
                )}
              >
                {top[1].username}
              </p>
              <div className="bg-primary flex h-full w-full flex-col items-center gap-4 rounded-t-xl pt-6 text-center shadow-2xl">
                <Medal rank={2} />
                <p className="text-primary-foreground text-3xl font-bold md:text-4xl">
                  {top[1].points}
                </p>
              </div>
            </div>
          )}

          <div
            className={clsx(
              "z-30 flex h-[60%] w-full translate-y-full flex-col items-center gap-3 opacity-0 transition-all",
              {
                "translate-y-0! opacity-100": apparition >= 3,
              },
              {
                "md:min-w-64": top.length < 2,
              },
            )}
          >
            <p
              className={clsx(
                "overflow-visible text-center text-2xl font-bold whitespace-nowrap text-white opacity-0 md:text-4xl",
                { "anim-balanced opacity-100": apparition >= 4 },
              )}
            >
              {winningNames}
            </p>
            <div className="bg-primary flex h-full w-full flex-col items-center gap-4 rounded-t-xl pt-6 text-center shadow-2xl">
              <Medal rank={1} />
              <p className="text-primary-foreground text-3xl font-bold md:text-4xl">
                {first.points}
              </p>
            </div>
          </div>

          {top[2] && (
            <div
              className={clsx(
                "z-10 flex h-[40%] w-full translate-y-full flex-col items-center gap-3 opacity-0 transition-all",
                {
                  "translate-y-0! opacity-100": apparition >= 1,
                },
              )}
            >
              <p
                className={clsx(
                  "overflow-visible text-center text-2xl font-bold whitespace-nowrap text-white md:text-4xl",
                  {
                    "anim-balanced": apparition >= 4,
                  },
                )}
              >
                {top[2].username}
              </p>
              <div className="bg-primary flex h-full w-full flex-col items-center gap-4 rounded-t-xl pt-6 text-center shadow-2xl">
                <Medal rank={3} />

                <p className="text-primary-foreground text-3xl font-bold md:text-4xl">
                  {top[2].points}
                </p>
              </div>
            </div>
          )}
        </div>
      </section>
    </>
  )
}

export default Podium
