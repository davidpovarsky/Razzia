/** Illustrative web ballot. No numeric keypad or implied correct answer. */
export function AnswerDevice() {
  return (
    <svg
      viewBox="0 0 220 260"
      width="100%"
      height="100%"
      aria-hidden="true"
      data-web-ballot=""
    >
      <rect
        x="20"
        y="8"
        width="180"
        height="244"
        rx="18"
        fill="#172339"
        stroke="#b7c4d1"
        strokeWidth="5"
      />
      <rect x="31" y="26" width="158" height="204" rx="7" fill="#fffaf1" />
      <circle cx="110" cy="240" r="5" fill="#b7c4d1" />
      {[46, 90, 134, 178].map((y) => (
        <g key={y} transform={`translate(45 ${y})`}>
          <rect width="130" height="32" rx="8" fill="#215280" />
          <circle
            cx="17"
            cy="16"
            r="8"
            fill="none"
            stroke="white"
            strokeWidth="3"
          />
          <path
            d="M36 16H112"
            stroke="white"
            strokeWidth="5"
            strokeLinecap="round"
          />
        </g>
      ))}
      <path
        d="M125 112l12 57 11-14 15 23 12-8-16-22 17-4z"
        fill="#ffcf46"
        stroke="#172339"
        strokeWidth="4"
        strokeLinejoin="round"
      />
    </svg>
  )
}
