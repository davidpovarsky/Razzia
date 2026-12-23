import React, { useEffect, useRef, useState, type CSSProperties } from "react"
import { connectedPlayerCountLabel, staffPartyCopy } from "./messages"
import {
  formatNumber,
  nameUnits,
  registerArrivals,
  registerPage,
  REGISTER_PAGE,
  type Snapshot,
} from "./scene-model"

const PAGE_MS = 8000
const GLOW_MS = 1100
type People = NonNullable<Snapshot["roster"]>

/** The staffroom register: a paged list of everyone in the room. */
export function StaffRegister({
  people,
  snapshot: s,
  still,
}: {
  people: People
  snapshot: Snapshot
  still: boolean
}) {
  const copy = staffPartyCopy(s.locale)
  const [index, setIndex] = useState(0)
  const [glowing, setGlowing] = useState<readonly string[]>([])
  const before = useRef<People | null>(null)
  const { page, pages, start, rows } = registerPage(people, index)
  const connected = people.filter((person) => person.connected).length
  const total = s.summary?.totalPlayers ?? connected
  const waiting = people.length - connected
  // The snapshot arrives several times a second; only a changed list counts.
  const identity = people.map((p) => `${p.id}:${p.connected}`).join("|")

  useEffect(() => {
    const arrived = before.current
      ? registerArrivals(before.current, people)
      : []
    before.current = people
    const newest = people.findIndex((person) => person.id === arrived.at(-1))

    if (newest < 0) {
      return
    }

    // The page with the newest caller opens, so everyone sees their own name.
    setIndex(Math.floor(newest / REGISTER_PAGE))

    if (s.lobby?.animateConnections !== false) {
      setGlowing((now) => [...now, ...arrived])
    }
  }, [identity])

  useEffect(() => {
    if (!glowing.length) {
      return
    }

    const timer = setTimeout(() => setGlowing([]), GLOW_MS)

    return () => clearTimeout(timer)
  }, [glowing])

  useEffect(() => {
    if (pages < 2 || still) {
      return
    }

    const timer = setTimeout(() => setIndex((page + 1) % pages), PAGE_MS)

    return () => clearTimeout(timer)
  }, [page, pages, still, identity])

  return (
    <aside
      className="sp-register"
      aria-label={copy.register}
      data-size={
        people.length <= 12 ? "few" : people.length <= 18 ? "some" : "full"
      }
    >
      <header>
        <h2 className="sp-section-title">{copy.register}</h2>
        <p className="sp-player-count">
          <strong>{formatNumber(s.locale, total)}</strong>{" "}
          {connectedPlayerCountLabel(s.locale, total)}
        </p>
      </header>
      {rows.length ? (
        <ul className="sp-players" key={page}>
          {rows.map((person) => {
            const { one, two } = nameUnits(person.label)

            return (
              <li
                key={person.id}
                data-connected={person.connected}
                data-arrived={glowing.includes(person.id) || undefined}
              >
                <bdi
                  style={
                    {
                      "--sp-one": one.toFixed(2),
                      "--sp-two": two.toFixed(2),
                    } as CSSProperties
                  }
                >
                  {person.label}
                </bdi>
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="sp-waiting">{copy.waitingPlayers}</p>
      )}
      <footer>
        <span>
          {pages > 1 ? (
            <bdi dir="ltr">
              {formatNumber(s.locale, start + 1)}–
              {formatNumber(s.locale, start + rows.length)} /{" "}
              {formatNumber(s.locale, people.length)}
            </bdi>
          ) : null}
        </span>
        <span className="sp-register-dots" aria-hidden="true">
          {pages > 1
            ? Array.from({ length: pages }, (_, dot) => (
                <i key={dot} data-current={dot === page} />
              ))
            : null}
        </span>
        <span>
          {waiting > 0
            ? copy.notYet.replace("{{count}}", formatNumber(s.locale, waiting))
            : null}
        </span>
      </footer>
    </aside>
  )
}
