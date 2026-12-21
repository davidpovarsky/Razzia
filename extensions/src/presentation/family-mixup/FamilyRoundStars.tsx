import { useId } from "react"

/** Faceted, gold foreground stars; the stage background and authored copy remain independent. */
export function FamilyRoundStars() {
  const uid = useId()
  const star = `${uid}-star`
  const gold = `${uid}-gold`
  const edge = `${uid}-edge`
  const silhouette =
    "M0 -112 30 -35 113 -29 49 24 70 104 0 59 -70 104 -49 24 -113 -29 -30 -35Z"

  return (
    <svg
      className="fm-stars-illustration"
      viewBox="0 0 780 780"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={gold} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop stopColor="#fff9d0" />
          <stop offset=".35" stopColor="#f9d55a" />
          <stop offset=".72" stopColor="#e6a527" />
          <stop offset="1" stopColor="#a86213" />
        </linearGradient>
        <linearGradient id={edge} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop stopColor="#c28a24" />
          <stop offset="1" stopColor="#84501b" />
        </linearGradient>
        <g id={star}>
          <path
            d={silhouette}
            fill={`url(#${edge})`}
            transform="translate(10 16)"
          />
          <path
            d={silhouette}
            fill={`url(#${gold})`}
            stroke="#c6902b"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <path
            d="M0 -112 0 0 -30 -35 -113 -29 -49 24 0 0 -70 104 0 59 0 0 70 104 49 24 0 0 113 -29 30 -35Z"
            fill="#fff4bd"
            opacity=".48"
          />
          <path
            d="M0 -112 30 -35 0 0 -30 -35Z M113 -29 49 24 0 0Z M70 104 0 59 0 0Z"
            fill="#fffad8"
            opacity=".65"
          />
        </g>
      </defs>
      <ellipse
        cx="390"
        cy="675"
        rx="222"
        ry="24"
        fill="#65451d"
        opacity=".12"
      />
      <g
        className="fm-star-secondary"
        transform="translate(173 425) rotate(-19) scale(.83)"
      >
        <use href={`#${star}`} />
      </g>
      <g
        className="fm-star-secondary"
        transform="translate(615 404) rotate(18) scale(.72)"
      >
        <use href={`#${star}`} />
      </g>
      <g transform="translate(390 360) rotate(-5) scale(1.75)">
        <use href={`#${star}`} />
      </g>
      <g fill="#f3c756">
        <path d="M155 166l7 20 20 7-20 7-7 20-7-20-20-7 20-7z" />
        <path d="M627 156l5 15 15 5-15 5-5 15-5-15-15-5 15-5z" />
        <circle cx="250" cy="604" r="9" />
        <circle cx="568" cy="584" r="7" />
      </g>
    </svg>
  )
}
