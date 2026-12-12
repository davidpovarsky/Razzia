import React from "react"
import { QuestionTitle, ThemeElement, type ThemeSDK } from "@tadazz/theme-sdk"
import { themeCopy } from "./messages"
import { openingDisplayYear } from "./scene-model"

/** Real text overlays only the counter windows; the original chrome and 3D title remain. */
function YearCounter({ sdk }: { sdk: ThemeSDK }) {
  const year = openingDisplayYear(sdk.snapshot)
  const digits = String(year).padStart(4, "0").split("")
  const cells = [
    { points: "340,165 416,176 416,346 340,334", x: 377, y: 330, size: 190 },
    { points: "422,177 491,187 497,354 423,346", x: 458, y: 340, size: 184 },
    { points: "498,188 564,198 571,362 499,354", x: 534, y: 348, size: 178 },
    { points: "571,199 644,209 652,368 576,360", x: 611, y: 356, size: 172 },
  ]

  return (
    <ThemeElement elementId="theme:year" className="tt-cover-year">
      <svg
        viewBox="0 0 1448 580"
        role="img"
        aria-label={String(year)}
        focusable="false"
      >
        <defs>
          <linearGradient id="tt-counter-cell" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#30271c" />
            <stop offset=".45" stopColor="#15110b" />
            <stop offset="1" stopColor="#21170d" />
          </linearGradient>
          <linearGradient id="tt-counter-ink" x1="0" y1="0" x2="0" y2="1">
            <stop stopColor="#fff0cc" />
            <stop offset="1" stopColor="#e7bd72" />
          </linearGradient>
        </defs>
        <polygon
          points="338,153 657,195 664,370 338,349"
          fill="url(#tt-counter-cell)"
        />
        {cells.map((cell, index) => (
          <g key={index}>
            <polygon points={cell.points} fill="url(#tt-counter-cell)" />
            <text
              className="tt-counter-digit"
              key={`${year}:${index}`}
              x="0"
              y="0"
              transform={`translate(${cell.x} ${cell.y}) skewY(6) scale(.56 1)`}
              fontSize={cell.size}
              textAnchor="middle"
              fill="url(#tt-counter-ink)"
              aria-hidden="true"
            >
              {digits[index]}
            </text>
          </g>
        ))}
        <path
          d="M419 167 L423 350 M494 178 L500 357 M568 188 L574 364"
          fill="none"
          stroke="#080602"
          strokeWidth="5"
        />
        <path
          d="M340 249 L416 258 M423 260 L494 270 M500 270 L568 280 M574 281 L648 290"
          fill="none"
          stroke="#090705"
          strokeWidth="3"
        />
        <path
          d="M340 252 L416 261 M423 263 L494 273 M500 273 L568 283 M574 284 L648 293"
          fill="none"
          stroke="#9c743b"
          strokeWidth="1"
          opacity=".7"
        />
      </svg>
    </ThemeElement>
  )
}

export function OriginalTimeCover({ sdk }: { sdk: ThemeSDK }) {
  const s = sdk.snapshot
  const copy = themeCopy(s.locale)
  const title = s.cardTitle || s.title || copy.themeName
  const defaultEnglish =
    /^time travellers(?:\s*[—–-]\s*the retro edition)?$/iu.test(title.trim())

  return (
    <section
      className="tt-opening tt-original-opening tt-scene"
      data-time-travellers-scene="opening"
    >
      <ThemeElement elementId="theme:brand" className="tt-brand">
        <img src={sdk.asset("shared/art/tadazz-logo.webp")} alt="Tadazz" />
      </ThemeElement>
      <figure className="tt-original-cover">
        <img
          src={sdk.asset("shared/art/poster.webp")}
          alt=""
          width="1448"
          height="580"
        />
        <YearCounter sdk={sdk} />
      </figure>
      <div
        className="tt-original-caption"
        data-default-english={defaultEnglish ? "true" : "false"}
      >
        <QuestionTitle className="tt-original-title">{title}</QuestionTitle>
        {s.scene?.subtitle ? (
          <p className="tt-subtitle" data-studio-element="subtitle" dir="auto">
            {s.scene.subtitle}
          </p>
        ) : null}
        {s.scene?.description ? <p dir="auto">{s.scene.description}</p> : null}
      </div>
    </section>
  )
}
