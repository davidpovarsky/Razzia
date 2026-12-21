import React, { memo } from "react"
import type { NumberQuestScene } from "./scene-model"

// Byte-provenance in original-artwork.provenance.json. Geometry and SVG text are original.
export const OpeningArtwork = memo(function OpeningArtwork() {
  return (
    <svg
      focusable="false"
      className="art"
      viewBox="0 0 1280 720"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="number-quest-0-gold" x1="0" y1="0" x2=".8" y2="1">
          <stop stopColor="#fff4bb" />
          <stop offset=".34" stopColor="#f3c557" />
          <stop offset=".68" stopColor="#c68029" />
          <stop offset="1" stopColor="#ffdd86" />
        </linearGradient>
        <linearGradient id="number-quest-0-accent" x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#77e9ed" />
          <stop offset="1" stopColor="#e7ff54" />
        </linearGradient>
        <linearGradient id="number-quest-0-dark" x2="1" y2="1">
          <stop stopColor="#303d8d" />
          <stop offset="1" stopColor="#111947" />
        </linearGradient>
        <radialGradient id="number-quest-0-planet" cx=".3" cy=".2">
          <stop stopColor="#77e9ed" />
          <stop offset=".56" stopColor="#197e89" />
          <stop offset="1" stopColor="#05333c" />
        </radialGradient>
        <radialGradient id="number-quest-0-dial">
          <stop stopColor="#895d42" />
          <stop offset=".7" stopColor="#3a2928" />
          <stop offset="1" stopColor="#1d1519" />
        </radialGradient>
        <filter
          id="number-quest-0-shadow"
          x="-50%"
          y="-50%"
          width="200%"
          height="200%"
        >
          <feDropShadow
            dx="0"
            dy="14"
            stdDeviation="12"
            floodColor="#000"
            floodOpacity=".48"
          />
        </filter>
      </defs>
      <g
        transform="translate(1040 250) rotate(-12)"
        filter="url(#number-quest-0-shadow)"
      >
        <path
          d="M-77.0 -77.0 L-53.0 -101.0 H101.0L77.0 -77.0Z"
          fill="#e7ff54"
          opacity=".75"
        />
        <path
          d="M77.0 -77.0L101.0 -101.0V53.0L77.0 77.0Z"
          fill="#e7ff54"
          opacity=".4"
        />
        <rect
          x="-77.0"
          y="-77.0"
          width="154"
          height="154"
          rx="20.02"
          fill="#e7ff54"
        />
        <text
          x="0"
          y="35.42"
          textAnchor="middle"
          fill="#111947"
          fontFamily="Arial"
          fontSize="115.5"
          fontWeight="900"
        >
          ×
        </text>
      </g>
      <g
        transform="translate(1100 500) rotate(14)"
        filter="url(#number-quest-0-shadow)"
      >
        <path
          d="M-61.0 -61.0 L-37.0 -85.0 H85.0L61.0 -61.0Z"
          fill="#77e9ed"
          opacity=".75"
        />
        <path
          d="M61.0 -61.0L85.0 -85.0V37.0L61.0 61.0Z"
          fill="#77e9ed"
          opacity=".4"
        />
        <rect
          x="-61.0"
          y="-61.0"
          width="122"
          height="122"
          rx="15.860000000000001"
          fill="#77e9ed"
        />
        <text
          x="0"
          y="28.060000000000002"
          textAnchor="middle"
          fill="#111947"
          fontFamily="Arial"
          fontSize="91.5"
          fontWeight="900"
        >
          7
        </text>
      </g>
      <g
        transform="translate(865 555) rotate(-9)"
        filter="url(#number-quest-0-shadow)"
      >
        <path
          d="M-41.0 -41.0 L-17.0 -65.0 H65.0L41.0 -41.0Z"
          fill="#ff83ad"
          opacity=".75"
        />
        <path
          d="M41.0 -41.0L65.0 -65.0V17.0L41.0 41.0Z"
          fill="#ff83ad"
          opacity=".4"
        />
        <rect
          x="-41.0"
          y="-41.0"
          width="82"
          height="82"
          rx="10.66"
          fill="#ff83ad"
        />
        <text
          x="0"
          y="18.86"
          textAnchor="middle"
          fill="#111947"
          fontFamily="Arial"
          fontSize="61.5"
          fontWeight="900"
        >
          +
        </text>
      </g>
      <g
        transform="translate(145 155) rotate(-14)"
        filter="url(#number-quest-0-shadow)"
      >
        <path
          d="M-48.0 -48.0 L-24.0 -72.0 H72.0L48.0 -48.0Z"
          fill="#ff83ad"
          opacity=".75"
        />
        <path
          d="M48.0 -48.0L72.0 -72.0V24.0L48.0 48.0Z"
          fill="#ff83ad"
          opacity=".4"
        />
        <rect
          x="-48.0"
          y="-48.0"
          width="96"
          height="96"
          rx="12.48"
          fill="#ff83ad"
        />
        <text
          x="0"
          y="22.080000000000002"
          textAnchor="middle"
          fill="#111947"
          fontFamily="Arial"
          fontSize="72.0"
          fontWeight="900"
        >
          3
        </text>
      </g>
      <g
        transform="translate(180 588) rotate(12)"
        filter="url(#number-quest-0-shadow)"
      >
        <path
          d="M-63.0 -63.0 L-39.0 -87.0 H87.0L63.0 -63.0Z"
          fill="#77e9ed"
          opacity=".75"
        />
        <path
          d="M63.0 -63.0L87.0 -87.0V39.0L63.0 63.0Z"
          fill="#77e9ed"
          opacity=".4"
        />
        <rect
          x="-63.0"
          y="-63.0"
          width="126"
          height="126"
          rx="16.38"
          fill="#77e9ed"
        />
        <text
          x="0"
          y="28.98"
          textAnchor="middle"
          fill="#111947"
          fontFamily="Arial"
          fontSize="94.5"
          fontWeight="900"
        >
          ÷
        </text>
      </g>
      <g
        transform="translate(1185 95) rotate(8)"
        filter="url(#number-quest-0-shadow)"
      >
        <path
          d="M-32.5 -32.5 L-8.5 -56.5 H56.5L32.5 -32.5Z"
          fill="#ff83ad"
          opacity=".75"
        />
        <path
          d="M32.5 -32.5L56.5 -56.5V8.5L32.5 32.5Z"
          fill="#ff83ad"
          opacity=".4"
        />
        <rect
          x="-32.5"
          y="-32.5"
          width="65"
          height="65"
          rx="8.450000000000001"
          fill="#ff83ad"
        />
        <text
          x="0"
          y="14.950000000000001"
          textAnchor="middle"
          fill="#111947"
          fontFamily="Arial"
          fontSize="48.75"
          fontWeight="900"
        >
          ?
        </text>
      </g>
      <circle
        cx="1068"
        cy="343"
        r="280"
        stroke="#77e9ed"
        opacity=".18"
        strokeWidth="2"
        strokeDasharray="5 12"
        fill="none"
      />
      <circle
        cx="170"
        cy="540"
        r="225"
        stroke="#77e9ed"
        opacity=".18"
        strokeWidth="2"
        strokeDasharray="5 12"
        fill="none"
      />
      <circle cx="312" cy="544" r="3" fill="#e7ff54" opacity="0.37" />
      <circle cx="65" cy="662" r="3" fill="#77e9ed" opacity="0.36" />
      <circle cx="917" cy="386" r="2" fill="#77e9ed" opacity="0.48" />
      <circle cx="442" cy="616" r="2" fill="#e7ff54" opacity="0.24" />
      <circle cx="197" cy="497" r="2" fill="#77e9ed" opacity="0.47" />
      <circle cx="757" cy="607" r="1" fill="#77e9ed" opacity="0.52" />
      <circle cx="1196" cy="428" r="2" fill="#e7ff54" opacity="0.33" />
      <circle cx="1029" cy="546" r="3" fill="#77e9ed" opacity="0.16" />
      <circle cx="466" cy="356" r="2" fill="#77e9ed" opacity="0.18" />
      <circle cx="1113" cy="425" r="3" fill="#e7ff54" opacity="0.35" />
      <circle cx="1008" cy="80" r="3" fill="#77e9ed" opacity="0.14" />
      <circle cx="766" cy="134" r="2" fill="#77e9ed" opacity="0.29" />
      <circle cx="120" cy="111" r="1" fill="#e7ff54" opacity="0.34" />
      <circle cx="528" cy="361" r="1.5" fill="#77e9ed" opacity="0.38" />
      <circle cx="1197" cy="566" r="1.5" fill="#77e9ed" opacity="0.38" />
      <circle cx="461" cy="154" r="3" fill="#e7ff54" opacity="0.45" />
      <circle cx="796" cy="546" r="2" fill="#77e9ed" opacity="0.47" />
      <circle cx="772" cy="164" r="1.5" fill="#77e9ed" opacity="0.30" />
      <circle cx="109" cy="166" r="2" fill="#e7ff54" opacity="0.14" />
      <circle cx="321" cy="151" r="1" fill="#77e9ed" opacity="0.30" />
      <circle cx="307" cy="530" r="1" fill="#77e9ed" opacity="0.25" />
      <circle cx="1013" cy="464" r="2" fill="#e7ff54" opacity="0.39" />
      <circle cx="307" cy="242" r="2" fill="#77e9ed" opacity="0.13" />
      <circle cx="974" cy="632" r="2" fill="#77e9ed" opacity="0.19" />
      <circle cx="632" cy="181" r="2" fill="#e7ff54" opacity="0.26" />
      <circle cx="29" cy="570" r="3" fill="#77e9ed" opacity="0.41" />
      <circle cx="81" cy="623" r="3" fill="#77e9ed" opacity="0.50" />
      <circle cx="566" cy="633" r="3" fill="#e7ff54" opacity="0.23" />
      <circle cx="124" cy="488" r="1.5" fill="#77e9ed" opacity="0.12" />
      <circle cx="314" cy="435" r="1.5" fill="#77e9ed" opacity="0.21" />
      <circle cx="560" cy="519" r="1.5" fill="#e7ff54" opacity="0.28" />
      <circle cx="426" cy="277" r="1" fill="#77e9ed" opacity="0.51" />
      <circle cx="952" cy="205" r="1.5" fill="#77e9ed" opacity="0.43" />
      <circle cx="771" cy="509" r="1.5" fill="#e7ff54" opacity="0.39" />
      <circle cx="342" cy="38" r="2" fill="#77e9ed" opacity="0.21" />
      <circle cx="1244" cy="640" r="1" fill="#77e9ed" opacity="0.22" />
      <circle cx="424" cy="350" r="1.5" fill="#e7ff54" opacity="0.30" />
      <circle cx="22" cy="187" r="1.5" fill="#77e9ed" opacity="0.17" />
      <circle cx="1086" cy="534" r="1" fill="#77e9ed" opacity="0.49" />
      <circle cx="976" cy="427" r="1.5" fill="#e7ff54" opacity="0.49" />
    </svg>
  )
})

export const LobbyArtwork = memo(function LobbyArtwork() {
  return (
    <svg
      focusable="false"
      className="art"
      viewBox="0 0 1280 720"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="number-quest-1-gold" x1="0" y1="0" x2=".8" y2="1">
          <stop stopColor="#fff4bb" />
          <stop offset=".34" stopColor="#f3c557" />
          <stop offset=".68" stopColor="#c68029" />
          <stop offset="1" stopColor="#ffdd86" />
        </linearGradient>
        <linearGradient id="number-quest-1-accent" x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#77e9ed" />
          <stop offset="1" stopColor="#e7ff54" />
        </linearGradient>
        <linearGradient id="number-quest-1-dark" x2="1" y2="1">
          <stop stopColor="#303d8d" />
          <stop offset="1" stopColor="#111947" />
        </linearGradient>
        <radialGradient id="number-quest-1-planet" cx=".3" cy=".2">
          <stop stopColor="#77e9ed" />
          <stop offset=".56" stopColor="#197e89" />
          <stop offset="1" stopColor="#05333c" />
        </radialGradient>
        <radialGradient id="number-quest-1-dial">
          <stop stopColor="#895d42" />
          <stop offset=".7" stopColor="#3a2928" />
          <stop offset="1" stopColor="#1d1519" />
        </radialGradient>
        <filter
          id="number-quest-1-shadow"
          x="-50%"
          y="-50%"
          width="200%"
          height="200%"
        >
          <feDropShadow
            dx="0"
            dy="14"
            stdDeviation="12"
            floodColor="#000"
            floodOpacity=".48"
          />
        </filter>
      </defs>
      <g
        transform="translate(1040 250) rotate(-12)"
        filter="url(#number-quest-1-shadow)"
      >
        <path
          d="M-77.0 -77.0 L-53.0 -101.0 H101.0L77.0 -77.0Z"
          fill="#e7ff54"
          opacity=".75"
        />
        <path
          d="M77.0 -77.0L101.0 -101.0V53.0L77.0 77.0Z"
          fill="#e7ff54"
          opacity=".4"
        />
        <rect
          x="-77.0"
          y="-77.0"
          width="154"
          height="154"
          rx="20.02"
          fill="#e7ff54"
        />
        <text
          x="0"
          y="35.42"
          textAnchor="middle"
          fill="#111947"
          fontFamily="Arial"
          fontSize="115.5"
          fontWeight="900"
        >
          ×
        </text>
      </g>
      <g
        transform="translate(1100 500) rotate(14)"
        filter="url(#number-quest-1-shadow)"
      >
        <path
          d="M-61.0 -61.0 L-37.0 -85.0 H85.0L61.0 -61.0Z"
          fill="#77e9ed"
          opacity=".75"
        />
        <path
          d="M61.0 -61.0L85.0 -85.0V37.0L61.0 61.0Z"
          fill="#77e9ed"
          opacity=".4"
        />
        <rect
          x="-61.0"
          y="-61.0"
          width="122"
          height="122"
          rx="15.860000000000001"
          fill="#77e9ed"
        />
        <text
          x="0"
          y="28.060000000000002"
          textAnchor="middle"
          fill="#111947"
          fontFamily="Arial"
          fontSize="91.5"
          fontWeight="900"
        >
          7
        </text>
      </g>
      <g
        transform="translate(865 555) rotate(-9)"
        filter="url(#number-quest-1-shadow)"
      >
        <path
          d="M-41.0 -41.0 L-17.0 -65.0 H65.0L41.0 -41.0Z"
          fill="#ff83ad"
          opacity=".75"
        />
        <path
          d="M41.0 -41.0L65.0 -65.0V17.0L41.0 41.0Z"
          fill="#ff83ad"
          opacity=".4"
        />
        <rect
          x="-41.0"
          y="-41.0"
          width="82"
          height="82"
          rx="10.66"
          fill="#ff83ad"
        />
        <text
          x="0"
          y="18.86"
          textAnchor="middle"
          fill="#111947"
          fontFamily="Arial"
          fontSize="61.5"
          fontWeight="900"
        >
          +
        </text>
      </g>
      <g
        transform="translate(145 155) rotate(-14)"
        filter="url(#number-quest-1-shadow)"
      >
        <path
          d="M-48.0 -48.0 L-24.0 -72.0 H72.0L48.0 -48.0Z"
          fill="#ff83ad"
          opacity=".75"
        />
        <path
          d="M48.0 -48.0L72.0 -72.0V24.0L48.0 48.0Z"
          fill="#ff83ad"
          opacity=".4"
        />
        <rect
          x="-48.0"
          y="-48.0"
          width="96"
          height="96"
          rx="12.48"
          fill="#ff83ad"
        />
        <text
          x="0"
          y="22.080000000000002"
          textAnchor="middle"
          fill="#111947"
          fontFamily="Arial"
          fontSize="72.0"
          fontWeight="900"
        >
          3
        </text>
      </g>
      <g
        transform="translate(180 588) rotate(12)"
        filter="url(#number-quest-1-shadow)"
      >
        <path
          d="M-63.0 -63.0 L-39.0 -87.0 H87.0L63.0 -63.0Z"
          fill="#77e9ed"
          opacity=".75"
        />
        <path
          d="M63.0 -63.0L87.0 -87.0V39.0L63.0 63.0Z"
          fill="#77e9ed"
          opacity=".4"
        />
        <rect
          x="-63.0"
          y="-63.0"
          width="126"
          height="126"
          rx="16.38"
          fill="#77e9ed"
        />
        <text
          x="0"
          y="28.98"
          textAnchor="middle"
          fill="#111947"
          fontFamily="Arial"
          fontSize="94.5"
          fontWeight="900"
        >
          ÷
        </text>
      </g>
      <g
        transform="translate(1185 95) rotate(8)"
        filter="url(#number-quest-1-shadow)"
      >
        <path
          d="M-32.5 -32.5 L-8.5 -56.5 H56.5L32.5 -32.5Z"
          fill="#ff83ad"
          opacity=".75"
        />
        <path
          d="M32.5 -32.5L56.5 -56.5V8.5L32.5 32.5Z"
          fill="#ff83ad"
          opacity=".4"
        />
        <rect
          x="-32.5"
          y="-32.5"
          width="65"
          height="65"
          rx="8.450000000000001"
          fill="#ff83ad"
        />
        <text
          x="0"
          y="14.950000000000001"
          textAnchor="middle"
          fill="#111947"
          fontFamily="Arial"
          fontSize="48.75"
          fontWeight="900"
        >
          ?
        </text>
      </g>
      <circle
        cx="1068"
        cy="343"
        r="280"
        stroke="#77e9ed"
        opacity=".18"
        strokeWidth="2"
        strokeDasharray="5 12"
        fill="none"
      />
      <circle
        cx="170"
        cy="540"
        r="225"
        stroke="#77e9ed"
        opacity=".18"
        strokeWidth="2"
        strokeDasharray="5 12"
        fill="none"
      />
      <circle cx="58" cy="150" r="1" fill="#e7ff54" opacity="0.17" />
      <circle cx="1047" cy="481" r="2" fill="#77e9ed" opacity="0.49" />
      <circle cx="1188" cy="257" r="3" fill="#77e9ed" opacity="0.40" />
      <circle cx="486" cy="532" r="1.5" fill="#e7ff54" opacity="0.33" />
      <circle cx="918" cy="79" r="2" fill="#77e9ed" opacity="0.39" />
      <circle cx="75" cy="549" r="2" fill="#77e9ed" opacity="0.42" />
      <circle cx="534" cy="25" r="1.5" fill="#e7ff54" opacity="0.49" />
      <circle cx="424" cy="481" r="1.5" fill="#77e9ed" opacity="0.25" />
      <circle cx="1175" cy="527" r="3" fill="#77e9ed" opacity="0.21" />
      <circle cx="985" cy="535" r="1.5" fill="#e7ff54" opacity="0.30" />
      <circle cx="1167" cy="364" r="1" fill="#77e9ed" opacity="0.28" />
      <circle cx="352" cy="233" r="2" fill="#77e9ed" opacity="0.38" />
      <circle cx="132" cy="313" r="1" fill="#e7ff54" opacity="0.23" />
      <circle cx="104" cy="424" r="3" fill="#77e9ed" opacity="0.28" />
      <circle cx="624" cy="551" r="1" fill="#77e9ed" opacity="0.35" />
      <circle cx="780" cy="318" r="1" fill="#e7ff54" opacity="0.33" />
      <circle cx="446" cy="201" r="3" fill="#77e9ed" opacity="0.34" />
      <circle cx="1100" cy="565" r="2" fill="#77e9ed" opacity="0.39" />
      <circle cx="371" cy="546" r="3" fill="#e7ff54" opacity="0.23" />
      <circle cx="210" cy="358" r="2" fill="#77e9ed" opacity="0.40" />
      <circle cx="161" cy="607" r="2" fill="#77e9ed" opacity="0.30" />
      <circle cx="982" cy="194" r="1" fill="#e7ff54" opacity="0.47" />
      <circle cx="389" cy="413" r="1" fill="#77e9ed" opacity="0.42" />
      <circle cx="233" cy="80" r="3" fill="#77e9ed" opacity="0.23" />
      <circle cx="529" cy="317" r="3" fill="#e7ff54" opacity="0.25" />
      <circle cx="513" cy="394" r="2" fill="#77e9ed" opacity="0.48" />
      <circle cx="1169" cy="417" r="3" fill="#77e9ed" opacity="0.24" />
      <circle cx="1227" cy="83" r="1.5" fill="#e7ff54" opacity="0.24" />
      <circle cx="172" cy="141" r="3" fill="#77e9ed" opacity="0.28" />
      <circle cx="204" cy="497" r="1" fill="#77e9ed" opacity="0.51" />
      <circle cx="638" cy="62" r="3" fill="#e7ff54" opacity="0.18" />
      <circle cx="417" cy="298" r="1" fill="#77e9ed" opacity="0.19" />
      <circle cx="1071" cy="373" r="1.5" fill="#77e9ed" opacity="0.27" />
      <circle cx="728" cy="124" r="1" fill="#e7ff54" opacity="0.33" />
      <circle cx="548" cy="156" r="2" fill="#77e9ed" opacity="0.18" />
      <circle cx="227" cy="364" r="1.5" fill="#77e9ed" opacity="0.35" />
      <circle cx="820" cy="172" r="3" fill="#e7ff54" opacity="0.44" />
      <circle cx="958" cy="385" r="1.5" fill="#77e9ed" opacity="0.46" />
      <circle cx="53" cy="207" r="2" fill="#77e9ed" opacity="0.36" />
      <circle cx="1044" cy="246" r="1" fill="#e7ff54" opacity="0.49" />
    </svg>
  )
})

export const RoundArtwork = memo(function RoundArtwork() {
  return (
    <svg
      focusable="false"
      className="art"
      viewBox="0 0 1280 720"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="number-quest-2-gold" x1="0" y1="0" x2=".8" y2="1">
          <stop stopColor="#fff4bb" />
          <stop offset=".34" stopColor="#f3c557" />
          <stop offset=".68" stopColor="#c68029" />
          <stop offset="1" stopColor="#ffdd86" />
        </linearGradient>
        <linearGradient id="number-quest-2-accent" x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#77e9ed" />
          <stop offset="1" stopColor="#e7ff54" />
        </linearGradient>
        <linearGradient id="number-quest-2-dark" x2="1" y2="1">
          <stop stopColor="#303d8d" />
          <stop offset="1" stopColor="#111947" />
        </linearGradient>
        <radialGradient id="number-quest-2-planet" cx=".3" cy=".2">
          <stop stopColor="#77e9ed" />
          <stop offset=".56" stopColor="#197e89" />
          <stop offset="1" stopColor="#05333c" />
        </radialGradient>
        <radialGradient id="number-quest-2-dial">
          <stop stopColor="#895d42" />
          <stop offset=".7" stopColor="#3a2928" />
          <stop offset="1" stopColor="#1d1519" />
        </radialGradient>
        <filter
          id="number-quest-2-shadow"
          x="-50%"
          y="-50%"
          width="200%"
          height="200%"
        >
          <feDropShadow
            dx="0"
            dy="14"
            stdDeviation="12"
            floodColor="#000"
            floodOpacity=".48"
          />
        </filter>
      </defs>
      <g
        transform="translate(1040 250) rotate(-12)"
        filter="url(#number-quest-2-shadow)"
      >
        <path
          d="M-77.0 -77.0 L-53.0 -101.0 H101.0L77.0 -77.0Z"
          fill="#e7ff54"
          opacity=".75"
        />
        <path
          d="M77.0 -77.0L101.0 -101.0V53.0L77.0 77.0Z"
          fill="#e7ff54"
          opacity=".4"
        />
        <rect
          x="-77.0"
          y="-77.0"
          width="154"
          height="154"
          rx="20.02"
          fill="#e7ff54"
        />
        <text
          x="0"
          y="35.42"
          textAnchor="middle"
          fill="#111947"
          fontFamily="Arial"
          fontSize="115.5"
          fontWeight="900"
        >
          ×
        </text>
      </g>
      <g
        transform="translate(1100 500) rotate(14)"
        filter="url(#number-quest-2-shadow)"
      >
        <path
          d="M-61.0 -61.0 L-37.0 -85.0 H85.0L61.0 -61.0Z"
          fill="#77e9ed"
          opacity=".75"
        />
        <path
          d="M61.0 -61.0L85.0 -85.0V37.0L61.0 61.0Z"
          fill="#77e9ed"
          opacity=".4"
        />
        <rect
          x="-61.0"
          y="-61.0"
          width="122"
          height="122"
          rx="15.860000000000001"
          fill="#77e9ed"
        />
        <text
          x="0"
          y="28.060000000000002"
          textAnchor="middle"
          fill="#111947"
          fontFamily="Arial"
          fontSize="91.5"
          fontWeight="900"
        >
          7
        </text>
      </g>
      <g
        transform="translate(865 555) rotate(-9)"
        filter="url(#number-quest-2-shadow)"
      >
        <path
          d="M-41.0 -41.0 L-17.0 -65.0 H65.0L41.0 -41.0Z"
          fill="#ff83ad"
          opacity=".75"
        />
        <path
          d="M41.0 -41.0L65.0 -65.0V17.0L41.0 41.0Z"
          fill="#ff83ad"
          opacity=".4"
        />
        <rect
          x="-41.0"
          y="-41.0"
          width="82"
          height="82"
          rx="10.66"
          fill="#ff83ad"
        />
        <text
          x="0"
          y="18.86"
          textAnchor="middle"
          fill="#111947"
          fontFamily="Arial"
          fontSize="61.5"
          fontWeight="900"
        >
          +
        </text>
      </g>
      <g
        transform="translate(145 155) rotate(-14)"
        filter="url(#number-quest-2-shadow)"
      >
        <path
          d="M-48.0 -48.0 L-24.0 -72.0 H72.0L48.0 -48.0Z"
          fill="#ff83ad"
          opacity=".75"
        />
        <path
          d="M48.0 -48.0L72.0 -72.0V24.0L48.0 48.0Z"
          fill="#ff83ad"
          opacity=".4"
        />
        <rect
          x="-48.0"
          y="-48.0"
          width="96"
          height="96"
          rx="12.48"
          fill="#ff83ad"
        />
        <text
          x="0"
          y="22.080000000000002"
          textAnchor="middle"
          fill="#111947"
          fontFamily="Arial"
          fontSize="72.0"
          fontWeight="900"
        >
          3
        </text>
      </g>
      <g
        transform="translate(180 588) rotate(12)"
        filter="url(#number-quest-2-shadow)"
      >
        <path
          d="M-63.0 -63.0 L-39.0 -87.0 H87.0L63.0 -63.0Z"
          fill="#77e9ed"
          opacity=".75"
        />
        <path
          d="M63.0 -63.0L87.0 -87.0V39.0L63.0 63.0Z"
          fill="#77e9ed"
          opacity=".4"
        />
        <rect
          x="-63.0"
          y="-63.0"
          width="126"
          height="126"
          rx="16.38"
          fill="#77e9ed"
        />
        <text
          x="0"
          y="28.98"
          textAnchor="middle"
          fill="#111947"
          fontFamily="Arial"
          fontSize="94.5"
          fontWeight="900"
        >
          ÷
        </text>
      </g>
      <g
        transform="translate(1185 95) rotate(8)"
        filter="url(#number-quest-2-shadow)"
      >
        <path
          d="M-32.5 -32.5 L-8.5 -56.5 H56.5L32.5 -32.5Z"
          fill="#ff83ad"
          opacity=".75"
        />
        <path
          d="M32.5 -32.5L56.5 -56.5V8.5L32.5 32.5Z"
          fill="#ff83ad"
          opacity=".4"
        />
        <rect
          x="-32.5"
          y="-32.5"
          width="65"
          height="65"
          rx="8.450000000000001"
          fill="#ff83ad"
        />
        <text
          x="0"
          y="14.950000000000001"
          textAnchor="middle"
          fill="#111947"
          fontFamily="Arial"
          fontSize="48.75"
          fontWeight="900"
        >
          ?
        </text>
      </g>
      <circle
        cx="1068"
        cy="343"
        r="280"
        stroke="#77e9ed"
        opacity=".18"
        strokeWidth="2"
        strokeDasharray="5 12"
        fill="none"
      />
      <circle
        cx="170"
        cy="540"
        r="225"
        stroke="#77e9ed"
        opacity=".18"
        strokeWidth="2"
        strokeDasharray="5 12"
        fill="none"
      />
      <circle cx="913" cy="127" r="3" fill="#e7ff54" opacity="0.15" />
      <circle cx="1037" cy="675" r="2" fill="#77e9ed" opacity="0.26" />
      <circle cx="1197" cy="571" r="2" fill="#77e9ed" opacity="0.21" />
      <circle cx="477" cy="583" r="1.5" fill="#e7ff54" opacity="0.48" />
      <circle cx="924" cy="299" r="1" fill="#77e9ed" opacity="0.48" />
      <circle cx="176" cy="601" r="3" fill="#77e9ed" opacity="0.39" />
      <circle cx="1151" cy="25" r="1.5" fill="#e7ff54" opacity="0.36" />
      <circle cx="432" cy="395" r="1.5" fill="#77e9ed" opacity="0.39" />
      <circle cx="1013" cy="137" r="2" fill="#77e9ed" opacity="0.24" />
      <circle cx="809" cy="398" r="1.5" fill="#e7ff54" opacity="0.15" />
      <circle cx="122" cy="361" r="2" fill="#77e9ed" opacity="0.27" />
      <circle cx="991" cy="295" r="1" fill="#77e9ed" opacity="0.24" />
      <circle cx="498" cy="584" r="1.5" fill="#e7ff54" opacity="0.17" />
      <circle cx="1172" cy="448" r="1.5" fill="#77e9ed" opacity="0.16" />
      <circle cx="546" cy="542" r="1.5" fill="#77e9ed" opacity="0.20" />
      <circle cx="870" cy="417" r="1" fill="#e7ff54" opacity="0.15" />
      <circle cx="302" cy="258" r="3" fill="#77e9ed" opacity="0.18" />
      <circle cx="373" cy="47" r="3" fill="#77e9ed" opacity="0.18" />
      <circle cx="71" cy="243" r="1" fill="#e7ff54" opacity="0.49" />
      <circle cx="627" cy="491" r="2" fill="#77e9ed" opacity="0.45" />
      <circle cx="134" cy="81" r="3" fill="#77e9ed" opacity="0.14" />
      <circle cx="70" cy="37" r="3" fill="#e7ff54" opacity="0.20" />
      <circle cx="20" cy="296" r="1" fill="#77e9ed" opacity="0.14" />
      <circle cx="532" cy="110" r="3" fill="#77e9ed" opacity="0.34" />
      <circle cx="1259" cy="199" r="3" fill="#e7ff54" opacity="0.26" />
      <circle cx="242" cy="551" r="1.5" fill="#77e9ed" opacity="0.25" />
      <circle cx="893" cy="361" r="1" fill="#77e9ed" opacity="0.34" />
      <circle cx="358" cy="254" r="1" fill="#e7ff54" opacity="0.52" />
      <circle cx="1025" cy="359" r="3" fill="#77e9ed" opacity="0.40" />
      <circle cx="70" cy="211" r="3" fill="#77e9ed" opacity="0.23" />
      <circle cx="390" cy="374" r="2" fill="#e7ff54" opacity="0.33" />
      <circle cx="793" cy="329" r="3" fill="#77e9ed" opacity="0.26" />
      <circle cx="1050" cy="69" r="3" fill="#77e9ed" opacity="0.22" />
      <circle cx="1257" cy="470" r="2" fill="#e7ff54" opacity="0.19" />
      <circle cx="437" cy="176" r="1" fill="#77e9ed" opacity="0.38" />
      <circle cx="979" cy="451" r="1" fill="#77e9ed" opacity="0.46" />
      <circle cx="602" cy="296" r="3" fill="#e7ff54" opacity="0.28" />
      <circle cx="508" cy="460" r="1.5" fill="#77e9ed" opacity="0.15" />
      <circle cx="698" cy="321" r="1" fill="#77e9ed" opacity="0.51" />
      <circle cx="1220" cy="132" r="1.5" fill="#e7ff54" opacity="0.16" />
    </svg>
  )
})

export const QuestionArtwork = memo(function QuestionArtwork() {
  return (
    <svg
      focusable="false"
      className="art"
      viewBox="0 0 1280 720"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="number-quest-3-gold" x1="0" y1="0" x2=".8" y2="1">
          <stop stopColor="#fff4bb" />
          <stop offset=".34" stopColor="#f3c557" />
          <stop offset=".68" stopColor="#c68029" />
          <stop offset="1" stopColor="#ffdd86" />
        </linearGradient>
        <linearGradient id="number-quest-3-accent" x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#77e9ed" />
          <stop offset="1" stopColor="#e7ff54" />
        </linearGradient>
        <linearGradient id="number-quest-3-dark" x2="1" y2="1">
          <stop stopColor="#303d8d" />
          <stop offset="1" stopColor="#111947" />
        </linearGradient>
        <radialGradient id="number-quest-3-planet" cx=".3" cy=".2">
          <stop stopColor="#77e9ed" />
          <stop offset=".56" stopColor="#197e89" />
          <stop offset="1" stopColor="#05333c" />
        </radialGradient>
        <radialGradient id="number-quest-3-dial">
          <stop stopColor="#895d42" />
          <stop offset=".7" stopColor="#3a2928" />
          <stop offset="1" stopColor="#1d1519" />
        </radialGradient>
        <filter
          id="number-quest-3-shadow"
          x="-50%"
          y="-50%"
          width="200%"
          height="200%"
        >
          <feDropShadow
            dx="0"
            dy="14"
            stdDeviation="12"
            floodColor="#000"
            floodOpacity=".48"
          />
        </filter>
      </defs>
      <g
        transform="translate(1040 250) rotate(-12)"
        filter="url(#number-quest-3-shadow)"
      >
        <path
          d="M-77.0 -77.0 L-53.0 -101.0 H101.0L77.0 -77.0Z"
          fill="#e7ff54"
          opacity=".75"
        />
        <path
          d="M77.0 -77.0L101.0 -101.0V53.0L77.0 77.0Z"
          fill="#e7ff54"
          opacity=".4"
        />
        <rect
          x="-77.0"
          y="-77.0"
          width="154"
          height="154"
          rx="20.02"
          fill="#e7ff54"
        />
        <text
          x="0"
          y="35.42"
          textAnchor="middle"
          fill="#111947"
          fontFamily="Arial"
          fontSize="115.5"
          fontWeight="900"
        >
          ×
        </text>
      </g>
      <g
        transform="translate(1100 500) rotate(14)"
        filter="url(#number-quest-3-shadow)"
      >
        <path
          d="M-61.0 -61.0 L-37.0 -85.0 H85.0L61.0 -61.0Z"
          fill="#77e9ed"
          opacity=".75"
        />
        <path
          d="M61.0 -61.0L85.0 -85.0V37.0L61.0 61.0Z"
          fill="#77e9ed"
          opacity=".4"
        />
        <rect
          x="-61.0"
          y="-61.0"
          width="122"
          height="122"
          rx="15.860000000000001"
          fill="#77e9ed"
        />
        <text
          x="0"
          y="28.060000000000002"
          textAnchor="middle"
          fill="#111947"
          fontFamily="Arial"
          fontSize="91.5"
          fontWeight="900"
        >
          7
        </text>
      </g>
      <g
        transform="translate(865 555) rotate(-9)"
        filter="url(#number-quest-3-shadow)"
      >
        <path
          d="M-41.0 -41.0 L-17.0 -65.0 H65.0L41.0 -41.0Z"
          fill="#ff83ad"
          opacity=".75"
        />
        <path
          d="M41.0 -41.0L65.0 -65.0V17.0L41.0 41.0Z"
          fill="#ff83ad"
          opacity=".4"
        />
        <rect
          x="-41.0"
          y="-41.0"
          width="82"
          height="82"
          rx="10.66"
          fill="#ff83ad"
        />
        <text
          x="0"
          y="18.86"
          textAnchor="middle"
          fill="#111947"
          fontFamily="Arial"
          fontSize="61.5"
          fontWeight="900"
        >
          +
        </text>
      </g>
      <g
        transform="translate(145 155) rotate(-14)"
        filter="url(#number-quest-3-shadow)"
      >
        <path
          d="M-48.0 -48.0 L-24.0 -72.0 H72.0L48.0 -48.0Z"
          fill="#ff83ad"
          opacity=".75"
        />
        <path
          d="M48.0 -48.0L72.0 -72.0V24.0L48.0 48.0Z"
          fill="#ff83ad"
          opacity=".4"
        />
        <rect
          x="-48.0"
          y="-48.0"
          width="96"
          height="96"
          rx="12.48"
          fill="#ff83ad"
        />
        <text
          x="0"
          y="22.080000000000002"
          textAnchor="middle"
          fill="#111947"
          fontFamily="Arial"
          fontSize="72.0"
          fontWeight="900"
        >
          3
        </text>
      </g>
      <g
        transform="translate(180 588) rotate(12)"
        filter="url(#number-quest-3-shadow)"
      >
        <path
          d="M-63.0 -63.0 L-39.0 -87.0 H87.0L63.0 -63.0Z"
          fill="#77e9ed"
          opacity=".75"
        />
        <path
          d="M63.0 -63.0L87.0 -87.0V39.0L63.0 63.0Z"
          fill="#77e9ed"
          opacity=".4"
        />
        <rect
          x="-63.0"
          y="-63.0"
          width="126"
          height="126"
          rx="16.38"
          fill="#77e9ed"
        />
        <text
          x="0"
          y="28.98"
          textAnchor="middle"
          fill="#111947"
          fontFamily="Arial"
          fontSize="94.5"
          fontWeight="900"
        >
          ÷
        </text>
      </g>
      <g
        transform="translate(1185 95) rotate(8)"
        filter="url(#number-quest-3-shadow)"
      >
        <path
          d="M-32.5 -32.5 L-8.5 -56.5 H56.5L32.5 -32.5Z"
          fill="#ff83ad"
          opacity=".75"
        />
        <path
          d="M32.5 -32.5L56.5 -56.5V8.5L32.5 32.5Z"
          fill="#ff83ad"
          opacity=".4"
        />
        <rect
          x="-32.5"
          y="-32.5"
          width="65"
          height="65"
          rx="8.450000000000001"
          fill="#ff83ad"
        />
        <text
          x="0"
          y="14.950000000000001"
          textAnchor="middle"
          fill="#111947"
          fontFamily="Arial"
          fontSize="48.75"
          fontWeight="900"
        >
          ?
        </text>
      </g>
      <circle
        cx="1068"
        cy="343"
        r="280"
        stroke="#77e9ed"
        opacity=".18"
        strokeWidth="2"
        strokeDasharray="5 12"
        fill="none"
      />
      <circle
        cx="170"
        cy="540"
        r="225"
        stroke="#77e9ed"
        opacity=".18"
        strokeWidth="2"
        strokeDasharray="5 12"
        fill="none"
      />
      <circle cx="194" cy="85" r="1" fill="#e7ff54" opacity="0.43" />
      <circle cx="889" cy="427" r="1.5" fill="#77e9ed" opacity="0.23" />
      <circle cx="655" cy="533" r="1.5" fill="#77e9ed" opacity="0.30" />
      <circle cx="1253" cy="353" r="3" fill="#e7ff54" opacity="0.27" />
      <circle cx="455" cy="574" r="3" fill="#77e9ed" opacity="0.35" />
      <circle cx="1016" cy="224" r="2" fill="#77e9ed" opacity="0.25" />
      <circle cx="1099" cy="395" r="3" fill="#e7ff54" opacity="0.26" />
      <circle cx="1239" cy="670" r="3" fill="#77e9ed" opacity="0.33" />
      <circle cx="874" cy="497" r="1" fill="#77e9ed" opacity="0.34" />
      <circle cx="378" cy="77" r="1.5" fill="#e7ff54" opacity="0.43" />
      <circle cx="278" cy="349" r="3" fill="#77e9ed" opacity="0.21" />
      <circle cx="76" cy="576" r="1" fill="#77e9ed" opacity="0.40" />
      <circle cx="561" cy="120" r="2" fill="#e7ff54" opacity="0.41" />
      <circle cx="924" cy="641" r="1.5" fill="#77e9ed" opacity="0.51" />
      <circle cx="809" cy="331" r="3" fill="#77e9ed" opacity="0.49" />
      <circle cx="773" cy="628" r="1.5" fill="#e7ff54" opacity="0.38" />
      <circle cx="927" cy="536" r="1" fill="#77e9ed" opacity="0.18" />
      <circle cx="1011" cy="323" r="1" fill="#77e9ed" opacity="0.31" />
      <circle cx="485" cy="283" r="3" fill="#e7ff54" opacity="0.31" />
      <circle cx="257" cy="152" r="3" fill="#77e9ed" opacity="0.41" />
      <circle cx="107" cy="198" r="1" fill="#77e9ed" opacity="0.19" />
      <circle cx="1049" cy="46" r="1.5" fill="#e7ff54" opacity="0.42" />
      <circle cx="889" cy="142" r="1" fill="#77e9ed" opacity="0.27" />
      <circle cx="49" cy="253" r="2" fill="#77e9ed" opacity="0.49" />
      <circle cx="887" cy="413" r="2" fill="#e7ff54" opacity="0.31" />
      <circle cx="697" cy="417" r="1" fill="#77e9ed" opacity="0.49" />
      <circle cx="1090" cy="537" r="1.5" fill="#77e9ed" opacity="0.37" />
      <circle cx="306" cy="339" r="2" fill="#e7ff54" opacity="0.52" />
      <circle cx="1130" cy="618" r="2" fill="#77e9ed" opacity="0.27" />
      <circle cx="557" cy="514" r="1" fill="#77e9ed" opacity="0.17" />
      <circle cx="995" cy="682" r="1" fill="#e7ff54" opacity="0.39" />
      <circle cx="348" cy="65" r="2" fill="#77e9ed" opacity="0.17" />
      <circle cx="1022" cy="205" r="3" fill="#77e9ed" opacity="0.17" />
      <circle cx="629" cy="459" r="1.5" fill="#e7ff54" opacity="0.46" />
      <circle cx="924" cy="369" r="1.5" fill="#77e9ed" opacity="0.39" />
      <circle cx="1000" cy="535" r="2" fill="#77e9ed" opacity="0.15" />
      <circle cx="1257" cy="195" r="3" fill="#e7ff54" opacity="0.31" />
      <circle cx="625" cy="548" r="1" fill="#77e9ed" opacity="0.46" />
      <circle cx="1044" cy="675" r="3" fill="#77e9ed" opacity="0.44" />
      <circle cx="506" cy="71" r="2" fill="#e7ff54" opacity="0.42" />
    </svg>
  )
})

export const RevealArtwork = memo(function RevealArtwork() {
  return (
    <svg
      focusable="false"
      className="art"
      viewBox="0 0 1280 720"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="number-quest-4-gold" x1="0" y1="0" x2=".8" y2="1">
          <stop stopColor="#fff4bb" />
          <stop offset=".34" stopColor="#f3c557" />
          <stop offset=".68" stopColor="#c68029" />
          <stop offset="1" stopColor="#ffdd86" />
        </linearGradient>
        <linearGradient id="number-quest-4-accent" x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#77e9ed" />
          <stop offset="1" stopColor="#e7ff54" />
        </linearGradient>
        <linearGradient id="number-quest-4-dark" x2="1" y2="1">
          <stop stopColor="#303d8d" />
          <stop offset="1" stopColor="#111947" />
        </linearGradient>
        <radialGradient id="number-quest-4-planet" cx=".3" cy=".2">
          <stop stopColor="#77e9ed" />
          <stop offset=".56" stopColor="#197e89" />
          <stop offset="1" stopColor="#05333c" />
        </radialGradient>
        <radialGradient id="number-quest-4-dial">
          <stop stopColor="#895d42" />
          <stop offset=".7" stopColor="#3a2928" />
          <stop offset="1" stopColor="#1d1519" />
        </radialGradient>
        <filter
          id="number-quest-4-shadow"
          x="-50%"
          y="-50%"
          width="200%"
          height="200%"
        >
          <feDropShadow
            dx="0"
            dy="14"
            stdDeviation="12"
            floodColor="#000"
            floodOpacity=".48"
          />
        </filter>
      </defs>
      <g
        transform="translate(1040 250) rotate(-12)"
        filter="url(#number-quest-4-shadow)"
      >
        <path
          d="M-77.0 -77.0 L-53.0 -101.0 H101.0L77.0 -77.0Z"
          fill="#e7ff54"
          opacity=".75"
        />
        <path
          d="M77.0 -77.0L101.0 -101.0V53.0L77.0 77.0Z"
          fill="#e7ff54"
          opacity=".4"
        />
        <rect
          x="-77.0"
          y="-77.0"
          width="154"
          height="154"
          rx="20.02"
          fill="#e7ff54"
        />
        <text
          x="0"
          y="35.42"
          textAnchor="middle"
          fill="#111947"
          fontFamily="Arial"
          fontSize="115.5"
          fontWeight="900"
        >
          ×
        </text>
      </g>
      <g
        transform="translate(1100 500) rotate(14)"
        filter="url(#number-quest-4-shadow)"
      >
        <path
          d="M-61.0 -61.0 L-37.0 -85.0 H85.0L61.0 -61.0Z"
          fill="#77e9ed"
          opacity=".75"
        />
        <path
          d="M61.0 -61.0L85.0 -85.0V37.0L61.0 61.0Z"
          fill="#77e9ed"
          opacity=".4"
        />
        <rect
          x="-61.0"
          y="-61.0"
          width="122"
          height="122"
          rx="15.860000000000001"
          fill="#77e9ed"
        />
        <text
          x="0"
          y="28.060000000000002"
          textAnchor="middle"
          fill="#111947"
          fontFamily="Arial"
          fontSize="91.5"
          fontWeight="900"
        >
          7
        </text>
      </g>
      <g
        transform="translate(865 555) rotate(-9)"
        filter="url(#number-quest-4-shadow)"
      >
        <path
          d="M-41.0 -41.0 L-17.0 -65.0 H65.0L41.0 -41.0Z"
          fill="#ff83ad"
          opacity=".75"
        />
        <path
          d="M41.0 -41.0L65.0 -65.0V17.0L41.0 41.0Z"
          fill="#ff83ad"
          opacity=".4"
        />
        <rect
          x="-41.0"
          y="-41.0"
          width="82"
          height="82"
          rx="10.66"
          fill="#ff83ad"
        />
        <text
          x="0"
          y="18.86"
          textAnchor="middle"
          fill="#111947"
          fontFamily="Arial"
          fontSize="61.5"
          fontWeight="900"
        >
          +
        </text>
      </g>
      <g
        transform="translate(145 155) rotate(-14)"
        filter="url(#number-quest-4-shadow)"
      >
        <path
          d="M-48.0 -48.0 L-24.0 -72.0 H72.0L48.0 -48.0Z"
          fill="#ff83ad"
          opacity=".75"
        />
        <path
          d="M48.0 -48.0L72.0 -72.0V24.0L48.0 48.0Z"
          fill="#ff83ad"
          opacity=".4"
        />
        <rect
          x="-48.0"
          y="-48.0"
          width="96"
          height="96"
          rx="12.48"
          fill="#ff83ad"
        />
        <text
          x="0"
          y="22.080000000000002"
          textAnchor="middle"
          fill="#111947"
          fontFamily="Arial"
          fontSize="72.0"
          fontWeight="900"
        >
          3
        </text>
      </g>
      <g
        transform="translate(180 588) rotate(12)"
        filter="url(#number-quest-4-shadow)"
      >
        <path
          d="M-63.0 -63.0 L-39.0 -87.0 H87.0L63.0 -63.0Z"
          fill="#77e9ed"
          opacity=".75"
        />
        <path
          d="M63.0 -63.0L87.0 -87.0V39.0L63.0 63.0Z"
          fill="#77e9ed"
          opacity=".4"
        />
        <rect
          x="-63.0"
          y="-63.0"
          width="126"
          height="126"
          rx="16.38"
          fill="#77e9ed"
        />
        <text
          x="0"
          y="28.98"
          textAnchor="middle"
          fill="#111947"
          fontFamily="Arial"
          fontSize="94.5"
          fontWeight="900"
        >
          ÷
        </text>
      </g>
      <g
        transform="translate(1185 95) rotate(8)"
        filter="url(#number-quest-4-shadow)"
      >
        <path
          d="M-32.5 -32.5 L-8.5 -56.5 H56.5L32.5 -32.5Z"
          fill="#ff83ad"
          opacity=".75"
        />
        <path
          d="M32.5 -32.5L56.5 -56.5V8.5L32.5 32.5Z"
          fill="#ff83ad"
          opacity=".4"
        />
        <rect
          x="-32.5"
          y="-32.5"
          width="65"
          height="65"
          rx="8.450000000000001"
          fill="#ff83ad"
        />
        <text
          x="0"
          y="14.950000000000001"
          textAnchor="middle"
          fill="#111947"
          fontFamily="Arial"
          fontSize="48.75"
          fontWeight="900"
        >
          ?
        </text>
      </g>
      <circle
        cx="1068"
        cy="343"
        r="280"
        stroke="#77e9ed"
        opacity=".18"
        strokeWidth="2"
        strokeDasharray="5 12"
        fill="none"
      />
      <circle
        cx="170"
        cy="540"
        r="225"
        stroke="#77e9ed"
        opacity=".18"
        strokeWidth="2"
        strokeDasharray="5 12"
        fill="none"
      />
      <circle cx="1111" cy="400" r="2" fill="#e7ff54" opacity="0.26" />
      <circle cx="87" cy="347" r="1.5" fill="#77e9ed" opacity="0.48" />
      <circle cx="446" cy="577" r="3" fill="#77e9ed" opacity="0.43" />
      <circle cx="818" cy="303" r="1" fill="#e7ff54" opacity="0.15" />
      <circle cx="762" cy="545" r="1" fill="#77e9ed" opacity="0.43" />
      <circle cx="754" cy="148" r="1.5" fill="#77e9ed" opacity="0.51" />
      <circle cx="1214" cy="610" r="1" fill="#e7ff54" opacity="0.39" />
      <circle cx="443" cy="480" r="3" fill="#77e9ed" opacity="0.51" />
      <circle cx="978" cy="561" r="3" fill="#77e9ed" opacity="0.21" />
      <circle cx="972" cy="476" r="3" fill="#e7ff54" opacity="0.52" />
      <circle cx="757" cy="191" r="3" fill="#77e9ed" opacity="0.18" />
      <circle cx="1107" cy="415" r="1" fill="#77e9ed" opacity="0.38" />
      <circle cx="1132" cy="169" r="2" fill="#e7ff54" opacity="0.28" />
      <circle cx="496" cy="645" r="2" fill="#77e9ed" opacity="0.41" />
      <circle cx="1145" cy="537" r="1.5" fill="#77e9ed" opacity="0.25" />
      <circle cx="946" cy="90" r="2" fill="#e7ff54" opacity="0.21" />
      <circle cx="646" cy="255" r="2" fill="#77e9ed" opacity="0.14" />
      <circle cx="430" cy="642" r="1.5" fill="#77e9ed" opacity="0.41" />
      <circle cx="267" cy="366" r="2" fill="#e7ff54" opacity="0.41" />
      <circle cx="1078" cy="486" r="3" fill="#77e9ed" opacity="0.26" />
      <circle cx="558" cy="336" r="2" fill="#77e9ed" opacity="0.19" />
      <circle cx="221" cy="103" r="1" fill="#e7ff54" opacity="0.34" />
      <circle cx="664" cy="391" r="1" fill="#77e9ed" opacity="0.17" />
      <circle cx="362" cy="192" r="3" fill="#77e9ed" opacity="0.21" />
      <circle cx="605" cy="660" r="3" fill="#e7ff54" opacity="0.22" />
      <circle cx="1030" cy="535" r="1" fill="#77e9ed" opacity="0.34" />
      <circle cx="571" cy="192" r="2" fill="#77e9ed" opacity="0.12" />
      <circle cx="1113" cy="363" r="1.5" fill="#e7ff54" opacity="0.31" />
      <circle cx="933" cy="384" r="3" fill="#77e9ed" opacity="0.19" />
      <circle cx="307" cy="271" r="3" fill="#77e9ed" opacity="0.15" />
      <circle cx="46" cy="156" r="1" fill="#e7ff54" opacity="0.16" />
      <circle cx="1215" cy="390" r="3" fill="#77e9ed" opacity="0.38" />
      <circle cx="526" cy="131" r="1" fill="#77e9ed" opacity="0.46" />
      <circle cx="671" cy="432" r="1.5" fill="#e7ff54" opacity="0.13" />
      <circle cx="667" cy="609" r="1.5" fill="#77e9ed" opacity="0.28" />
      <circle cx="1173" cy="154" r="1.5" fill="#77e9ed" opacity="0.28" />
      <circle cx="992" cy="540" r="1.5" fill="#e7ff54" opacity="0.44" />
      <circle cx="546" cy="39" r="1" fill="#77e9ed" opacity="0.32" />
      <circle cx="270" cy="47" r="2" fill="#77e9ed" opacity="0.35" />
      <circle cx="825" cy="390" r="2" fill="#e7ff54" opacity="0.33" />
    </svg>
  )
})

export const LeaderboardArtwork = memo(function LeaderboardArtwork() {
  return (
    <svg
      focusable="false"
      className="art"
      viewBox="0 0 1280 720"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="number-quest-5-gold" x1="0" y1="0" x2=".8" y2="1">
          <stop stopColor="#fff4bb" />
          <stop offset=".34" stopColor="#f3c557" />
          <stop offset=".68" stopColor="#c68029" />
          <stop offset="1" stopColor="#ffdd86" />
        </linearGradient>
        <linearGradient id="number-quest-5-accent" x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#77e9ed" />
          <stop offset="1" stopColor="#e7ff54" />
        </linearGradient>
        <linearGradient id="number-quest-5-dark" x2="1" y2="1">
          <stop stopColor="#303d8d" />
          <stop offset="1" stopColor="#111947" />
        </linearGradient>
        <radialGradient id="number-quest-5-planet" cx=".3" cy=".2">
          <stop stopColor="#77e9ed" />
          <stop offset=".56" stopColor="#197e89" />
          <stop offset="1" stopColor="#05333c" />
        </radialGradient>
        <radialGradient id="number-quest-5-dial">
          <stop stopColor="#895d42" />
          <stop offset=".7" stopColor="#3a2928" />
          <stop offset="1" stopColor="#1d1519" />
        </radialGradient>
        <filter
          id="number-quest-5-shadow"
          x="-50%"
          y="-50%"
          width="200%"
          height="200%"
        >
          <feDropShadow
            dx="0"
            dy="14"
            stdDeviation="12"
            floodColor="#000"
            floodOpacity=".48"
          />
        </filter>
      </defs>
      <g
        transform="translate(1040 250) rotate(-12)"
        filter="url(#number-quest-5-shadow)"
      >
        <path
          d="M-77.0 -77.0 L-53.0 -101.0 H101.0L77.0 -77.0Z"
          fill="#e7ff54"
          opacity=".75"
        />
        <path
          d="M77.0 -77.0L101.0 -101.0V53.0L77.0 77.0Z"
          fill="#e7ff54"
          opacity=".4"
        />
        <rect
          x="-77.0"
          y="-77.0"
          width="154"
          height="154"
          rx="20.02"
          fill="#e7ff54"
        />
        <text
          x="0"
          y="35.42"
          textAnchor="middle"
          fill="#111947"
          fontFamily="Arial"
          fontSize="115.5"
          fontWeight="900"
        >
          ×
        </text>
      </g>
      <g
        transform="translate(1100 500) rotate(14)"
        filter="url(#number-quest-5-shadow)"
      >
        <path
          d="M-61.0 -61.0 L-37.0 -85.0 H85.0L61.0 -61.0Z"
          fill="#77e9ed"
          opacity=".75"
        />
        <path
          d="M61.0 -61.0L85.0 -85.0V37.0L61.0 61.0Z"
          fill="#77e9ed"
          opacity=".4"
        />
        <rect
          x="-61.0"
          y="-61.0"
          width="122"
          height="122"
          rx="15.860000000000001"
          fill="#77e9ed"
        />
        <text
          x="0"
          y="28.060000000000002"
          textAnchor="middle"
          fill="#111947"
          fontFamily="Arial"
          fontSize="91.5"
          fontWeight="900"
        >
          7
        </text>
      </g>
      <g
        transform="translate(865 555) rotate(-9)"
        filter="url(#number-quest-5-shadow)"
      >
        <path
          d="M-41.0 -41.0 L-17.0 -65.0 H65.0L41.0 -41.0Z"
          fill="#ff83ad"
          opacity=".75"
        />
        <path
          d="M41.0 -41.0L65.0 -65.0V17.0L41.0 41.0Z"
          fill="#ff83ad"
          opacity=".4"
        />
        <rect
          x="-41.0"
          y="-41.0"
          width="82"
          height="82"
          rx="10.66"
          fill="#ff83ad"
        />
        <text
          x="0"
          y="18.86"
          textAnchor="middle"
          fill="#111947"
          fontFamily="Arial"
          fontSize="61.5"
          fontWeight="900"
        >
          +
        </text>
      </g>
      <g
        transform="translate(145 155) rotate(-14)"
        filter="url(#number-quest-5-shadow)"
      >
        <path
          d="M-48.0 -48.0 L-24.0 -72.0 H72.0L48.0 -48.0Z"
          fill="#ff83ad"
          opacity=".75"
        />
        <path
          d="M48.0 -48.0L72.0 -72.0V24.0L48.0 48.0Z"
          fill="#ff83ad"
          opacity=".4"
        />
        <rect
          x="-48.0"
          y="-48.0"
          width="96"
          height="96"
          rx="12.48"
          fill="#ff83ad"
        />
        <text
          x="0"
          y="22.080000000000002"
          textAnchor="middle"
          fill="#111947"
          fontFamily="Arial"
          fontSize="72.0"
          fontWeight="900"
        >
          3
        </text>
      </g>
      <g
        transform="translate(180 588) rotate(12)"
        filter="url(#number-quest-5-shadow)"
      >
        <path
          d="M-63.0 -63.0 L-39.0 -87.0 H87.0L63.0 -63.0Z"
          fill="#77e9ed"
          opacity=".75"
        />
        <path
          d="M63.0 -63.0L87.0 -87.0V39.0L63.0 63.0Z"
          fill="#77e9ed"
          opacity=".4"
        />
        <rect
          x="-63.0"
          y="-63.0"
          width="126"
          height="126"
          rx="16.38"
          fill="#77e9ed"
        />
        <text
          x="0"
          y="28.98"
          textAnchor="middle"
          fill="#111947"
          fontFamily="Arial"
          fontSize="94.5"
          fontWeight="900"
        >
          ÷
        </text>
      </g>
      <g
        transform="translate(1185 95) rotate(8)"
        filter="url(#number-quest-5-shadow)"
      >
        <path
          d="M-32.5 -32.5 L-8.5 -56.5 H56.5L32.5 -32.5Z"
          fill="#ff83ad"
          opacity=".75"
        />
        <path
          d="M32.5 -32.5L56.5 -56.5V8.5L32.5 32.5Z"
          fill="#ff83ad"
          opacity=".4"
        />
        <rect
          x="-32.5"
          y="-32.5"
          width="65"
          height="65"
          rx="8.450000000000001"
          fill="#ff83ad"
        />
        <text
          x="0"
          y="14.950000000000001"
          textAnchor="middle"
          fill="#111947"
          fontFamily="Arial"
          fontSize="48.75"
          fontWeight="900"
        >
          ?
        </text>
      </g>
      <circle
        cx="1068"
        cy="343"
        r="280"
        stroke="#77e9ed"
        opacity=".18"
        strokeWidth="2"
        strokeDasharray="5 12"
        fill="none"
      />
      <circle
        cx="170"
        cy="540"
        r="225"
        stroke="#77e9ed"
        opacity=".18"
        strokeWidth="2"
        strokeDasharray="5 12"
        fill="none"
      />
      <circle cx="465" cy="265" r="1" fill="#e7ff54" opacity="0.46" />
      <circle cx="1025" cy="90" r="2" fill="#77e9ed" opacity="0.25" />
      <circle cx="372" cy="419" r="2" fill="#77e9ed" opacity="0.15" />
      <circle cx="663" cy="188" r="1.5" fill="#e7ff54" opacity="0.47" />
      <circle cx="681" cy="679" r="1" fill="#77e9ed" opacity="0.19" />
      <circle cx="273" cy="216" r="1.5" fill="#77e9ed" opacity="0.42" />
      <circle cx="793" cy="265" r="3" fill="#e7ff54" opacity="0.15" />
      <circle cx="265" cy="34" r="3" fill="#77e9ed" opacity="0.14" />
      <circle cx="408" cy="333" r="2" fill="#77e9ed" opacity="0.38" />
      <circle cx="395" cy="193" r="2" fill="#e7ff54" opacity="0.44" />
      <circle cx="560" cy="529" r="1.5" fill="#77e9ed" opacity="0.24" />
      <circle cx="1234" cy="28" r="1.5" fill="#77e9ed" opacity="0.33" />
      <circle cx="195" cy="110" r="1" fill="#e7ff54" opacity="0.36" />
      <circle cx="1255" cy="82" r="1.5" fill="#77e9ed" opacity="0.18" />
      <circle cx="160" cy="421" r="3" fill="#77e9ed" opacity="0.41" />
      <circle cx="422" cy="399" r="1.5" fill="#e7ff54" opacity="0.28" />
      <circle cx="393" cy="165" r="2" fill="#77e9ed" opacity="0.43" />
      <circle cx="1196" cy="645" r="3" fill="#77e9ed" opacity="0.30" />
      <circle cx="80" cy="45" r="1" fill="#e7ff54" opacity="0.34" />
      <circle cx="1131" cy="520" r="1" fill="#77e9ed" opacity="0.20" />
      <circle cx="468" cy="104" r="2" fill="#77e9ed" opacity="0.34" />
      <circle cx="534" cy="648" r="1" fill="#e7ff54" opacity="0.49" />
      <circle cx="493" cy="91" r="1.5" fill="#77e9ed" opacity="0.13" />
      <circle cx="331" cy="271" r="3" fill="#77e9ed" opacity="0.31" />
      <circle cx="708" cy="342" r="1.5" fill="#e7ff54" opacity="0.44" />
      <circle cx="740" cy="630" r="2" fill="#77e9ed" opacity="0.44" />
      <circle cx="1105" cy="447" r="1.5" fill="#77e9ed" opacity="0.44" />
      <circle cx="187" cy="358" r="3" fill="#e7ff54" opacity="0.40" />
      <circle cx="551" cy="91" r="1" fill="#77e9ed" opacity="0.21" />
      <circle cx="356" cy="339" r="1" fill="#77e9ed" opacity="0.18" />
      <circle cx="1244" cy="418" r="1" fill="#e7ff54" opacity="0.29" />
      <circle cx="1217" cy="439" r="2" fill="#77e9ed" opacity="0.16" />
      <circle cx="186" cy="328" r="3" fill="#77e9ed" opacity="0.37" />
      <circle cx="57" cy="175" r="2" fill="#e7ff54" opacity="0.36" />
      <circle cx="1084" cy="168" r="1.5" fill="#77e9ed" opacity="0.37" />
      <circle cx="355" cy="247" r="2" fill="#77e9ed" opacity="0.37" />
      <circle cx="237" cy="335" r="1.5" fill="#e7ff54" opacity="0.23" />
      <circle cx="392" cy="306" r="2" fill="#77e9ed" opacity="0.42" />
      <circle cx="271" cy="99" r="1.5" fill="#77e9ed" opacity="0.39" />
      <circle cx="673" cy="626" r="1" fill="#e7ff54" opacity="0.26" />
    </svg>
  )
})

export const WinnerArtwork = memo(function WinnerArtwork() {
  return (
    <svg
      focusable="false"
      className="art"
      viewBox="0 0 1280 720"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="number-quest-6-gold" x1="0" y1="0" x2=".8" y2="1">
          <stop stopColor="#fff4bb" />
          <stop offset=".34" stopColor="#f3c557" />
          <stop offset=".68" stopColor="#c68029" />
          <stop offset="1" stopColor="#ffdd86" />
        </linearGradient>
        <linearGradient id="number-quest-6-accent" x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#77e9ed" />
          <stop offset="1" stopColor="#e7ff54" />
        </linearGradient>
        <linearGradient id="number-quest-6-dark" x2="1" y2="1">
          <stop stopColor="#303d8d" />
          <stop offset="1" stopColor="#111947" />
        </linearGradient>
        <radialGradient id="number-quest-6-planet" cx=".3" cy=".2">
          <stop stopColor="#77e9ed" />
          <stop offset=".56" stopColor="#197e89" />
          <stop offset="1" stopColor="#05333c" />
        </radialGradient>
        <radialGradient id="number-quest-6-dial">
          <stop stopColor="#895d42" />
          <stop offset=".7" stopColor="#3a2928" />
          <stop offset="1" stopColor="#1d1519" />
        </radialGradient>
        <filter
          id="number-quest-6-shadow"
          x="-50%"
          y="-50%"
          width="200%"
          height="200%"
        >
          <feDropShadow
            dx="0"
            dy="14"
            stdDeviation="12"
            floodColor="#000"
            floodOpacity=".48"
          />
        </filter>
      </defs>
      <g
        transform="translate(1040 250) rotate(-12)"
        filter="url(#number-quest-6-shadow)"
      >
        <path
          d="M-77.0 -77.0 L-53.0 -101.0 H101.0L77.0 -77.0Z"
          fill="#e7ff54"
          opacity=".75"
        />
        <path
          d="M77.0 -77.0L101.0 -101.0V53.0L77.0 77.0Z"
          fill="#e7ff54"
          opacity=".4"
        />
        <rect
          x="-77.0"
          y="-77.0"
          width="154"
          height="154"
          rx="20.02"
          fill="#e7ff54"
        />
        <text
          x="0"
          y="35.42"
          textAnchor="middle"
          fill="#111947"
          fontFamily="Arial"
          fontSize="115.5"
          fontWeight="900"
        >
          ×
        </text>
      </g>
      <g
        transform="translate(1100 500) rotate(14)"
        filter="url(#number-quest-6-shadow)"
      >
        <path
          d="M-61.0 -61.0 L-37.0 -85.0 H85.0L61.0 -61.0Z"
          fill="#77e9ed"
          opacity=".75"
        />
        <path
          d="M61.0 -61.0L85.0 -85.0V37.0L61.0 61.0Z"
          fill="#77e9ed"
          opacity=".4"
        />
        <rect
          x="-61.0"
          y="-61.0"
          width="122"
          height="122"
          rx="15.860000000000001"
          fill="#77e9ed"
        />
        <text
          x="0"
          y="28.060000000000002"
          textAnchor="middle"
          fill="#111947"
          fontFamily="Arial"
          fontSize="91.5"
          fontWeight="900"
        >
          7
        </text>
      </g>
      <g
        transform="translate(865 555) rotate(-9)"
        filter="url(#number-quest-6-shadow)"
      >
        <path
          d="M-41.0 -41.0 L-17.0 -65.0 H65.0L41.0 -41.0Z"
          fill="#ff83ad"
          opacity=".75"
        />
        <path
          d="M41.0 -41.0L65.0 -65.0V17.0L41.0 41.0Z"
          fill="#ff83ad"
          opacity=".4"
        />
        <rect
          x="-41.0"
          y="-41.0"
          width="82"
          height="82"
          rx="10.66"
          fill="#ff83ad"
        />
        <text
          x="0"
          y="18.86"
          textAnchor="middle"
          fill="#111947"
          fontFamily="Arial"
          fontSize="61.5"
          fontWeight="900"
        >
          +
        </text>
      </g>
      <g
        transform="translate(145 155) rotate(-14)"
        filter="url(#number-quest-6-shadow)"
      >
        <path
          d="M-48.0 -48.0 L-24.0 -72.0 H72.0L48.0 -48.0Z"
          fill="#ff83ad"
          opacity=".75"
        />
        <path
          d="M48.0 -48.0L72.0 -72.0V24.0L48.0 48.0Z"
          fill="#ff83ad"
          opacity=".4"
        />
        <rect
          x="-48.0"
          y="-48.0"
          width="96"
          height="96"
          rx="12.48"
          fill="#ff83ad"
        />
        <text
          x="0"
          y="22.080000000000002"
          textAnchor="middle"
          fill="#111947"
          fontFamily="Arial"
          fontSize="72.0"
          fontWeight="900"
        >
          3
        </text>
      </g>
      <g
        transform="translate(180 588) rotate(12)"
        filter="url(#number-quest-6-shadow)"
      >
        <path
          d="M-63.0 -63.0 L-39.0 -87.0 H87.0L63.0 -63.0Z"
          fill="#77e9ed"
          opacity=".75"
        />
        <path
          d="M63.0 -63.0L87.0 -87.0V39.0L63.0 63.0Z"
          fill="#77e9ed"
          opacity=".4"
        />
        <rect
          x="-63.0"
          y="-63.0"
          width="126"
          height="126"
          rx="16.38"
          fill="#77e9ed"
        />
        <text
          x="0"
          y="28.98"
          textAnchor="middle"
          fill="#111947"
          fontFamily="Arial"
          fontSize="94.5"
          fontWeight="900"
        >
          ÷
        </text>
      </g>
      <g
        transform="translate(1185 95) rotate(8)"
        filter="url(#number-quest-6-shadow)"
      >
        <path
          d="M-32.5 -32.5 L-8.5 -56.5 H56.5L32.5 -32.5Z"
          fill="#ff83ad"
          opacity=".75"
        />
        <path
          d="M32.5 -32.5L56.5 -56.5V8.5L32.5 32.5Z"
          fill="#ff83ad"
          opacity=".4"
        />
        <rect
          x="-32.5"
          y="-32.5"
          width="65"
          height="65"
          rx="8.450000000000001"
          fill="#ff83ad"
        />
        <text
          x="0"
          y="14.950000000000001"
          textAnchor="middle"
          fill="#111947"
          fontFamily="Arial"
          fontSize="48.75"
          fontWeight="900"
        >
          ?
        </text>
      </g>
      <circle
        cx="1068"
        cy="343"
        r="280"
        stroke="#77e9ed"
        opacity=".18"
        strokeWidth="2"
        strokeDasharray="5 12"
        fill="none"
      />
      <circle
        cx="170"
        cy="540"
        r="225"
        stroke="#77e9ed"
        opacity=".18"
        strokeWidth="2"
        strokeDasharray="5 12"
        fill="none"
      />
      <circle cx="1012" cy="279" r="1.5" fill="#e7ff54" opacity="0.46" />
      <circle cx="138" cy="637" r="1" fill="#77e9ed" opacity="0.51" />
      <circle cx="1135" cy="355" r="1" fill="#77e9ed" opacity="0.23" />
      <circle cx="46" cy="29" r="3" fill="#e7ff54" opacity="0.36" />
      <circle cx="1229" cy="336" r="1" fill="#77e9ed" opacity="0.29" />
      <circle cx="209" cy="33" r="1.5" fill="#77e9ed" opacity="0.23" />
      <circle cx="223" cy="689" r="3" fill="#e7ff54" opacity="0.38" />
      <circle cx="640" cy="323" r="2" fill="#77e9ed" opacity="0.36" />
      <circle cx="718" cy="372" r="1.5" fill="#77e9ed" opacity="0.39" />
      <circle cx="716" cy="530" r="3" fill="#e7ff54" opacity="0.18" />
      <circle cx="734" cy="75" r="1.5" fill="#77e9ed" opacity="0.21" />
      <circle cx="661" cy="587" r="1" fill="#77e9ed" opacity="0.51" />
      <circle cx="726" cy="301" r="1" fill="#e7ff54" opacity="0.33" />
      <circle cx="236" cy="566" r="1" fill="#77e9ed" opacity="0.32" />
      <circle cx="202" cy="541" r="3" fill="#77e9ed" opacity="0.13" />
      <circle cx="431" cy="569" r="2" fill="#e7ff54" opacity="0.38" />
      <circle cx="372" cy="282" r="1.5" fill="#77e9ed" opacity="0.47" />
      <circle cx="170" cy="604" r="2" fill="#77e9ed" opacity="0.19" />
      <circle cx="798" cy="98" r="1.5" fill="#e7ff54" opacity="0.40" />
      <circle cx="808" cy="672" r="3" fill="#77e9ed" opacity="0.43" />
      <circle cx="246" cy="83" r="2" fill="#77e9ed" opacity="0.17" />
      <circle cx="1195" cy="168" r="1" fill="#e7ff54" opacity="0.51" />
      <circle cx="161" cy="539" r="1" fill="#77e9ed" opacity="0.51" />
      <circle cx="714" cy="351" r="1" fill="#77e9ed" opacity="0.30" />
      <circle cx="660" cy="652" r="1.5" fill="#e7ff54" opacity="0.36" />
      <circle cx="604" cy="425" r="2" fill="#77e9ed" opacity="0.29" />
      <circle cx="230" cy="677" r="3" fill="#77e9ed" opacity="0.19" />
      <circle cx="1031" cy="494" r="3" fill="#e7ff54" opacity="0.27" />
      <circle cx="1072" cy="560" r="3" fill="#77e9ed" opacity="0.39" />
      <circle cx="372" cy="523" r="1.5" fill="#77e9ed" opacity="0.42" />
      <circle cx="44" cy="617" r="1" fill="#e7ff54" opacity="0.50" />
      <circle cx="1028" cy="234" r="1" fill="#77e9ed" opacity="0.20" />
      <circle cx="1228" cy="517" r="1.5" fill="#77e9ed" opacity="0.33" />
      <circle cx="120" cy="643" r="1.5" fill="#e7ff54" opacity="0.38" />
      <circle cx="576" cy="166" r="2" fill="#77e9ed" opacity="0.34" />
      <circle cx="174" cy="173" r="2" fill="#77e9ed" opacity="0.13" />
      <circle cx="332" cy="146" r="3" fill="#e7ff54" opacity="0.50" />
      <circle cx="365" cy="192" r="2" fill="#77e9ed" opacity="0.40" />
      <circle cx="178" cy="491" r="3" fill="#77e9ed" opacity="0.48" />
      <circle cx="881" cy="671" r="2" fill="#e7ff54" opacity="0.37" />
    </svg>
  )
})

export const OriginalConfetti = memo(function OriginalConfetti() {
  return (
    <svg
      focusable="false"
      className="nq-confetti"
      aria-hidden="true"
      viewBox="0 0 1280 720"
    >
      <rect
        x="954"
        y="230"
        width="7"
        height="7"
        rx="1"
        fill="#e7ff54"
        opacity=".8"
        transform="rotate(17 954 230)"
      />
      <rect
        x="964"
        y="356"
        width="7"
        height="6"
        rx="1"
        fill="#e7ff54"
        opacity=".8"
        transform="rotate(-47 964 356)"
      />
      <rect
        x="475"
        y="607"
        width="6"
        height="3"
        rx="1"
        fill="#77e9ed"
        opacity=".8"
        transform="rotate(-53 475 607)"
      />
      <rect
        x="281"
        y="631"
        width="10"
        height="4"
        rx="1"
        fill="#fff2b6"
        opacity=".8"
        transform="rotate(68 281 631)"
      />
      <rect
        x="869"
        y="242"
        width="9"
        height="3"
        rx="1"
        fill="#ff83ad"
        opacity=".8"
        transform="rotate(-29 869 242)"
      />
      <rect
        x="1208"
        y="233"
        width="13"
        height="5"
        rx="1"
        fill="#ff83ad"
        opacity=".8"
        transform="rotate(-25 1208 233)"
      />
      <rect
        x="1101"
        y="480"
        width="9"
        height="7"
        rx="1"
        fill="#ff83ad"
        opacity=".8"
        transform="rotate(-70 1101 480)"
      />
      <rect
        x="1006"
        y="159"
        width="8"
        height="6"
        rx="1"
        fill="#ff83ad"
        opacity=".8"
        transform="rotate(-55 1006 159)"
      />
      <rect
        x="1005"
        y="366"
        width="7"
        height="3"
        rx="1"
        fill="#ff83ad"
        opacity=".8"
        transform="rotate(44 1005 366)"
      />
      <rect
        x="274"
        y="586"
        width="7"
        height="6"
        rx="1"
        fill="#ff83ad"
        opacity=".8"
        transform="rotate(-75 274 586)"
      />
      <rect
        x="1146"
        y="498"
        width="12"
        height="6"
        rx="1"
        fill="#fff2b6"
        opacity=".8"
        transform="rotate(-13 1146 498)"
      />
      <rect
        x="152"
        y="190"
        width="13"
        height="3"
        rx="1"
        fill="#ff83ad"
        opacity=".8"
        transform="rotate(-5 152 190)"
      />
      <rect
        x="40"
        y="566"
        width="9"
        height="7"
        rx="1"
        fill="#77e9ed"
        opacity=".8"
        transform="rotate(79 40 566)"
      />
      <rect
        x="468"
        y="244"
        width="12"
        height="4"
        rx="1"
        fill="#e7ff54"
        opacity=".8"
        transform="rotate(17 468 244)"
      />
      <rect
        x="77"
        y="498"
        width="13"
        height="5"
        rx="1"
        fill="#e7ff54"
        opacity=".8"
        transform="rotate(61 77 498)"
      />
      <rect
        x="317"
        y="46"
        width="11"
        height="5"
        rx="1"
        fill="#77e9ed"
        opacity=".8"
        transform="rotate(57 317 46)"
      />
      <rect
        x="214"
        y="476"
        width="10"
        height="6"
        rx="1"
        fill="#77e9ed"
        opacity=".8"
        transform="rotate(-34 214 476)"
      />
      <rect
        x="568"
        y="382"
        width="6"
        height="7"
        rx="1"
        fill="#fff2b6"
        opacity=".8"
        transform="rotate(8 568 382)"
      />
      <rect
        x="293"
        y="350"
        width="7"
        height="3"
        rx="1"
        fill="#fff2b6"
        opacity=".8"
        transform="rotate(-39 293 350)"
      />
      <rect
        x="860"
        y="449"
        width="10"
        height="5"
        rx="1"
        fill="#ff83ad"
        opacity=".8"
        transform="rotate(26 860 449)"
      />
      <rect
        x="536"
        y="283"
        width="6"
        height="6"
        rx="1"
        fill="#fff2b6"
        opacity=".8"
        transform="rotate(4 536 283)"
      />
      <rect
        x="880"
        y="154"
        width="8"
        height="6"
        rx="1"
        fill="#fff2b6"
        opacity=".8"
        transform="rotate(64 880 154)"
      />
      <rect
        x="1139"
        y="686"
        width="6"
        height="3"
        rx="1"
        fill="#fff2b6"
        opacity=".8"
        transform="rotate(-76 1139 686)"
      />
      <rect
        x="703"
        y="165"
        width="9"
        height="7"
        rx="1"
        fill="#fff2b6"
        opacity=".8"
        transform="rotate(16 703 165)"
      />
      <rect
        x="260"
        y="277"
        width="6"
        height="7"
        rx="1"
        fill="#e7ff54"
        opacity=".8"
        transform="rotate(77 260 277)"
      />
      <rect
        x="127"
        y="150"
        width="8"
        height="7"
        rx="1"
        fill="#ff83ad"
        opacity=".8"
        transform="rotate(-68 127 150)"
      />
      <rect
        x="1171"
        y="269"
        width="9"
        height="5"
        rx="1"
        fill="#fff2b6"
        opacity=".8"
        transform="rotate(-57 1171 269)"
      />
      <rect
        x="621"
        y="399"
        width="13"
        height="5"
        rx="1"
        fill="#77e9ed"
        opacity=".8"
        transform="rotate(25 621 399)"
      />
      <rect
        x="1203"
        y="536"
        width="13"
        height="7"
        rx="1"
        fill="#77e9ed"
        opacity=".8"
        transform="rotate(4 1203 536)"
      />
      <rect
        x="239"
        y="374"
        width="10"
        height="7"
        rx="1"
        fill="#ff83ad"
        opacity=".8"
        transform="rotate(-59 239 374)"
      />
      <rect
        x="982"
        y="481"
        width="12"
        height="3"
        rx="1"
        fill="#ff83ad"
        opacity=".8"
        transform="rotate(44 982 481)"
      />
      <rect
        x="66"
        y="147"
        width="8"
        height="7"
        rx="1"
        fill="#e7ff54"
        opacity=".8"
        transform="rotate(75 66 147)"
      />
      <rect
        x="511"
        y="342"
        width="10"
        height="5"
        rx="1"
        fill="#fff2b6"
        opacity=".8"
        transform="rotate(4 511 342)"
      />
      <rect
        x="425"
        y="137"
        width="7"
        height="3"
        rx="1"
        fill="#ff83ad"
        opacity=".8"
        transform="rotate(36 425 137)"
      />
      <rect
        x="581"
        y="160"
        width="13"
        height="5"
        rx="1"
        fill="#ff83ad"
        opacity=".8"
        transform="rotate(-10 581 160)"
      />
      <rect
        x="221"
        y="584"
        width="12"
        height="3"
        rx="1"
        fill="#ff83ad"
        opacity=".8"
        transform="rotate(-4 221 584)"
      />
      <rect
        x="341"
        y="504"
        width="11"
        height="7"
        rx="1"
        fill="#ff83ad"
        opacity=".8"
        transform="rotate(33 341 504)"
      />
      <rect
        x="1148"
        y="666"
        width="10"
        height="3"
        rx="1"
        fill="#77e9ed"
        opacity=".8"
        transform="rotate(45 1148 666)"
      />
      <rect
        x="349"
        y="431"
        width="6"
        height="5"
        rx="1"
        fill="#ff83ad"
        opacity=".8"
        transform="rotate(28 349 431)"
      />
      <rect
        x="229"
        y="283"
        width="11"
        height="3"
        rx="1"
        fill="#ff83ad"
        opacity=".8"
        transform="rotate(60 229 283)"
      />
      <rect
        x="108"
        y="38"
        width="13"
        height="7"
        rx="1"
        fill="#77e9ed"
        opacity=".8"
        transform="rotate(12 108 38)"
      />
      <rect
        x="601"
        y="30"
        width="11"
        height="5"
        rx="1"
        fill="#e7ff54"
        opacity=".8"
        transform="rotate(14 601 30)"
      />
      <rect
        x="34"
        y="641"
        width="10"
        height="5"
        rx="1"
        fill="#77e9ed"
        opacity=".8"
        transform="rotate(-30 34 641)"
      />
      <rect
        x="954"
        y="318"
        width="12"
        height="4"
        rx="1"
        fill="#77e9ed"
        opacity=".8"
        transform="rotate(-6 954 318)"
      />
      <rect
        x="1214"
        y="232"
        width="13"
        height="5"
        rx="1"
        fill="#e7ff54"
        opacity=".8"
        transform="rotate(-37 1214 232)"
      />
      <rect
        x="633"
        y="456"
        width="9"
        height="5"
        rx="1"
        fill="#77e9ed"
        opacity=".8"
        transform="rotate(34 633 456)"
      />
      <rect
        x="654"
        y="627"
        width="10"
        height="4"
        rx="1"
        fill="#ff83ad"
        opacity=".8"
        transform="rotate(-21 654 627)"
      />
      <rect
        x="1256"
        y="130"
        width="13"
        height="7"
        rx="1"
        fill="#fff2b6"
        opacity=".8"
        transform="rotate(66 1256 130)"
      />
      <rect
        x="1133"
        y="337"
        width="7"
        height="4"
        rx="1"
        fill="#e7ff54"
        opacity=".8"
        transform="rotate(-49 1133 337)"
      />
      <rect
        x="65"
        y="336"
        width="9"
        height="6"
        rx="1"
        fill="#77e9ed"
        opacity=".8"
        transform="rotate(6 65 336)"
      />
      <rect
        x="385"
        y="354"
        width="13"
        height="3"
        rx="1"
        fill="#77e9ed"
        opacity=".8"
        transform="rotate(-20 385 354)"
      />
      <rect
        x="185"
        y="407"
        width="9"
        height="4"
        rx="1"
        fill="#e7ff54"
        opacity=".8"
        transform="rotate(-55 185 407)"
      />
      <rect
        x="1094"
        y="443"
        width="11"
        height="7"
        rx="1"
        fill="#fff2b6"
        opacity=".8"
        transform="rotate(73 1094 443)"
      />
      <rect
        x="303"
        y="646"
        width="6"
        height="6"
        rx="1"
        fill="#e7ff54"
        opacity=".8"
        transform="rotate(16 303 646)"
      />
      <rect
        x="1190"
        y="606"
        width="7"
        height="6"
        rx="1"
        fill="#fff2b6"
        opacity=".8"
        transform="rotate(14 1190 606)"
      />
      <rect
        x="277"
        y="655"
        width="13"
        height="6"
        rx="1"
        fill="#77e9ed"
        opacity=".8"
        transform="rotate(33 277 655)"
      />
      <rect
        x="582"
        y="251"
        width="6"
        height="5"
        rx="1"
        fill="#77e9ed"
        opacity=".8"
        transform="rotate(-52 582 251)"
      />
      <rect
        x="1181"
        y="320"
        width="9"
        height="7"
        rx="1"
        fill="#e7ff54"
        opacity=".8"
        transform="rotate(-58 1181 320)"
      />
      <rect
        x="1179"
        y="520"
        width="10"
        height="3"
        rx="1"
        fill="#ff83ad"
        opacity=".8"
        transform="rotate(-68 1179 520)"
      />
      <rect
        x="1202"
        y="433"
        width="12"
        height="5"
        rx="1"
        fill="#e7ff54"
        opacity=".8"
        transform="rotate(5 1202 433)"
      />
      <rect
        x="1081"
        y="283"
        width="8"
        height="6"
        rx="1"
        fill="#fff2b6"
        opacity=".8"
        transform="rotate(-34 1081 283)"
      />
      <rect
        x="1094"
        y="524"
        width="8"
        height="3"
        rx="1"
        fill="#77e9ed"
        opacity=".8"
        transform="rotate(23 1094 524)"
      />
      <rect
        x="290"
        y="249"
        width="11"
        height="6"
        rx="1"
        fill="#e7ff54"
        opacity=".8"
        transform="rotate(37 290 249)"
      />
      <rect
        x="135"
        y="658"
        width="10"
        height="5"
        rx="1"
        fill="#e7ff54"
        opacity=".8"
        transform="rotate(-41 135 658)"
      />
      <rect
        x="969"
        y="450"
        width="12"
        height="6"
        rx="1"
        fill="#77e9ed"
        opacity=".8"
        transform="rotate(-69 969 450)"
      />
      <rect
        x="1222"
        y="507"
        width="11"
        height="3"
        rx="1"
        fill="#fff2b6"
        opacity=".8"
        transform="rotate(-19 1222 507)"
      />
      <rect
        x="703"
        y="31"
        width="13"
        height="7"
        rx="1"
        fill="#fff2b6"
        opacity=".8"
        transform="rotate(58 703 31)"
      />
      <rect
        x="355"
        y="136"
        width="7"
        height="6"
        rx="1"
        fill="#ff83ad"
        opacity=".8"
        transform="rotate(-64 355 136)"
      />
      <rect
        x="1245"
        y="368"
        width="7"
        height="6"
        rx="1"
        fill="#77e9ed"
        opacity=".8"
        transform="rotate(7 1245 368)"
      />
      <rect
        x="1057"
        y="367"
        width="8"
        height="7"
        rx="1"
        fill="#77e9ed"
        opacity=".8"
        transform="rotate(50 1057 367)"
      />
      <rect
        x="117"
        y="272"
        width="12"
        height="7"
        rx="1"
        fill="#fff2b6"
        opacity=".8"
        transform="rotate(-69 117 272)"
      />
      <rect
        x="231"
        y="278"
        width="8"
        height="7"
        rx="1"
        fill="#77e9ed"
        opacity=".8"
        transform="rotate(-64 231 278)"
      />
      <rect
        x="1237"
        y="38"
        width="6"
        height="7"
        rx="1"
        fill="#fff2b6"
        opacity=".8"
        transform="rotate(68 1237 38)"
      />
      <rect
        x="220"
        y="390"
        width="6"
        height="6"
        rx="1"
        fill="#77e9ed"
        opacity=".8"
        transform="rotate(-16 220 390)"
      />
      <rect
        x="267"
        y="391"
        width="11"
        height="7"
        rx="1"
        fill="#ff83ad"
        opacity=".8"
        transform="rotate(-68 267 391)"
      />
    </svg>
  )
})

export const OriginalTrophy = memo(function OriginalTrophy() {
  return (
    <svg
      focusable="false"
      viewBox="0 0 360 350"
      className="trophy"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="number-quest-6-metal" x1="0" x2="1" y1="0" y2=".2">
          <stop stopColor="#a65c19" />
          <stop offset=".21" stopColor="#f7c65a" />
          <stop offset=".4" stopColor="#fff5b1" />
          <stop offset=".55" stopColor="#db8e24" />
          <stop offset=".8" stopColor="#ffe898" />
          <stop offset="1" stopColor="#ab621d" />
        </linearGradient>
        <linearGradient id="number-quest-6-rim">
          <stop stopColor="#fff2ae" />
          <stop offset=".5" stopColor="#be7723" />
          <stop offset="1" stopColor="#fbe398" />
        </linearGradient>
      </defs>
      <g stroke="url(#number-quest-6-metal)" strokeWidth="20" fill="none">
        <path d="M86 62H31Q24 153 114 169" />
        <path d="M274 62H329Q336 153 246 169" />
      </g>
      <path
        d="M82 35H278L258 133Q242 204 180 220Q118 204 102 133Z"
        fill="url(#number-quest-6-metal)"
      />
      <ellipse
        cx="180"
        cy="35"
        rx="98"
        ry="17"
        fill="url(#number-quest-6-rim)"
      />
      <ellipse cx="180" cy="35" rx="83" ry="8" fill="#704519" />
      <path d="M166 213H194V270H166Z" fill="url(#number-quest-6-metal)" />
      <path
        d="M118 280Q121 261 180 261T242 280V298H118Z"
        fill="url(#number-quest-6-metal)"
      />
      <path d="M96 300H264L281 332H79Z" fill="url(#number-quest-6-metal)" />
      <path
        d="M180 85l11 24 27 3-20 18 6 27-24-14-24 14 6-27-20-18 27-3Z"
        fill="#8f5418"
        opacity=".52"
      />
      <path
        d="M115 58Q125 159 157 185"
        fill="none"
        stroke="#fff4c1"
        strokeWidth="7"
        strokeLinecap="round"
        opacity=".6"
      />
    </svg>
  )
})

export const ClosingArtwork = memo(function ClosingArtwork() {
  return (
    <svg
      focusable="false"
      className="art"
      viewBox="0 0 1280 720"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="number-quest-7-gold" x1="0" y1="0" x2=".8" y2="1">
          <stop stopColor="#fff4bb" />
          <stop offset=".34" stopColor="#f3c557" />
          <stop offset=".68" stopColor="#c68029" />
          <stop offset="1" stopColor="#ffdd86" />
        </linearGradient>
        <linearGradient id="number-quest-7-accent" x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#77e9ed" />
          <stop offset="1" stopColor="#e7ff54" />
        </linearGradient>
        <linearGradient id="number-quest-7-dark" x2="1" y2="1">
          <stop stopColor="#303d8d" />
          <stop offset="1" stopColor="#111947" />
        </linearGradient>
        <radialGradient id="number-quest-7-planet" cx=".3" cy=".2">
          <stop stopColor="#77e9ed" />
          <stop offset=".56" stopColor="#197e89" />
          <stop offset="1" stopColor="#05333c" />
        </radialGradient>
        <radialGradient id="number-quest-7-dial">
          <stop stopColor="#895d42" />
          <stop offset=".7" stopColor="#3a2928" />
          <stop offset="1" stopColor="#1d1519" />
        </radialGradient>
        <filter
          id="number-quest-7-shadow"
          x="-50%"
          y="-50%"
          width="200%"
          height="200%"
        >
          <feDropShadow
            dx="0"
            dy="14"
            stdDeviation="12"
            floodColor="#000"
            floodOpacity=".48"
          />
        </filter>
      </defs>
      <g
        transform="translate(1040 250) rotate(-12)"
        filter="url(#number-quest-7-shadow)"
      >
        <path
          d="M-77.0 -77.0 L-53.0 -101.0 H101.0L77.0 -77.0Z"
          fill="#e7ff54"
          opacity=".75"
        />
        <path
          d="M77.0 -77.0L101.0 -101.0V53.0L77.0 77.0Z"
          fill="#e7ff54"
          opacity=".4"
        />
        <rect
          x="-77.0"
          y="-77.0"
          width="154"
          height="154"
          rx="20.02"
          fill="#e7ff54"
        />
        <text
          x="0"
          y="35.42"
          textAnchor="middle"
          fill="#111947"
          fontFamily="Arial"
          fontSize="115.5"
          fontWeight="900"
        >
          ×
        </text>
      </g>
      <g
        transform="translate(1100 500) rotate(14)"
        filter="url(#number-quest-7-shadow)"
      >
        <path
          d="M-61.0 -61.0 L-37.0 -85.0 H85.0L61.0 -61.0Z"
          fill="#77e9ed"
          opacity=".75"
        />
        <path
          d="M61.0 -61.0L85.0 -85.0V37.0L61.0 61.0Z"
          fill="#77e9ed"
          opacity=".4"
        />
        <rect
          x="-61.0"
          y="-61.0"
          width="122"
          height="122"
          rx="15.860000000000001"
          fill="#77e9ed"
        />
        <text
          x="0"
          y="28.060000000000002"
          textAnchor="middle"
          fill="#111947"
          fontFamily="Arial"
          fontSize="91.5"
          fontWeight="900"
        >
          7
        </text>
      </g>
      <g
        transform="translate(865 555) rotate(-9)"
        filter="url(#number-quest-7-shadow)"
      >
        <path
          d="M-41.0 -41.0 L-17.0 -65.0 H65.0L41.0 -41.0Z"
          fill="#ff83ad"
          opacity=".75"
        />
        <path
          d="M41.0 -41.0L65.0 -65.0V17.0L41.0 41.0Z"
          fill="#ff83ad"
          opacity=".4"
        />
        <rect
          x="-41.0"
          y="-41.0"
          width="82"
          height="82"
          rx="10.66"
          fill="#ff83ad"
        />
        <text
          x="0"
          y="18.86"
          textAnchor="middle"
          fill="#111947"
          fontFamily="Arial"
          fontSize="61.5"
          fontWeight="900"
        >
          +
        </text>
      </g>
      <g
        transform="translate(145 155) rotate(-14)"
        filter="url(#number-quest-7-shadow)"
      >
        <path
          d="M-48.0 -48.0 L-24.0 -72.0 H72.0L48.0 -48.0Z"
          fill="#ff83ad"
          opacity=".75"
        />
        <path
          d="M48.0 -48.0L72.0 -72.0V24.0L48.0 48.0Z"
          fill="#ff83ad"
          opacity=".4"
        />
        <rect
          x="-48.0"
          y="-48.0"
          width="96"
          height="96"
          rx="12.48"
          fill="#ff83ad"
        />
        <text
          x="0"
          y="22.080000000000002"
          textAnchor="middle"
          fill="#111947"
          fontFamily="Arial"
          fontSize="72.0"
          fontWeight="900"
        >
          3
        </text>
      </g>
      <g
        transform="translate(180 588) rotate(12)"
        filter="url(#number-quest-7-shadow)"
      >
        <path
          d="M-63.0 -63.0 L-39.0 -87.0 H87.0L63.0 -63.0Z"
          fill="#77e9ed"
          opacity=".75"
        />
        <path
          d="M63.0 -63.0L87.0 -87.0V39.0L63.0 63.0Z"
          fill="#77e9ed"
          opacity=".4"
        />
        <rect
          x="-63.0"
          y="-63.0"
          width="126"
          height="126"
          rx="16.38"
          fill="#77e9ed"
        />
        <text
          x="0"
          y="28.98"
          textAnchor="middle"
          fill="#111947"
          fontFamily="Arial"
          fontSize="94.5"
          fontWeight="900"
        >
          ÷
        </text>
      </g>
      <g
        transform="translate(1185 95) rotate(8)"
        filter="url(#number-quest-7-shadow)"
      >
        <path
          d="M-32.5 -32.5 L-8.5 -56.5 H56.5L32.5 -32.5Z"
          fill="#ff83ad"
          opacity=".75"
        />
        <path
          d="M32.5 -32.5L56.5 -56.5V8.5L32.5 32.5Z"
          fill="#ff83ad"
          opacity=".4"
        />
        <rect
          x="-32.5"
          y="-32.5"
          width="65"
          height="65"
          rx="8.450000000000001"
          fill="#ff83ad"
        />
        <text
          x="0"
          y="14.950000000000001"
          textAnchor="middle"
          fill="#111947"
          fontFamily="Arial"
          fontSize="48.75"
          fontWeight="900"
        >
          ?
        </text>
      </g>
      <circle
        cx="1068"
        cy="343"
        r="280"
        stroke="#77e9ed"
        opacity=".18"
        strokeWidth="2"
        strokeDasharray="5 12"
        fill="none"
      />
      <circle
        cx="170"
        cy="540"
        r="225"
        stroke="#77e9ed"
        opacity=".18"
        strokeWidth="2"
        strokeDasharray="5 12"
        fill="none"
      />
      <circle cx="1078" cy="612" r="1.5" fill="#e7ff54" opacity="0.19" />
      <circle cx="1179" cy="320" r="3" fill="#77e9ed" opacity="0.46" />
      <circle cx="422" cy="633" r="1" fill="#77e9ed" opacity="0.36" />
      <circle cx="1057" cy="689" r="1" fill="#e7ff54" opacity="0.52" />
      <circle cx="400" cy="356" r="1.5" fill="#77e9ed" opacity="0.47" />
      <circle cx="244" cy="357" r="2" fill="#77e9ed" opacity="0.36" />
      <circle cx="838" cy="406" r="1.5" fill="#e7ff54" opacity="0.22" />
      <circle cx="428" cy="571" r="3" fill="#77e9ed" opacity="0.38" />
      <circle cx="556" cy="372" r="2" fill="#77e9ed" opacity="0.35" />
      <circle cx="544" cy="208" r="1" fill="#e7ff54" opacity="0.38" />
      <circle cx="202" cy="39" r="2" fill="#77e9ed" opacity="0.19" />
      <circle cx="597" cy="518" r="3" fill="#77e9ed" opacity="0.21" />
      <circle cx="376" cy="506" r="2" fill="#e7ff54" opacity="0.16" />
      <circle cx="329" cy="326" r="1" fill="#77e9ed" opacity="0.14" />
      <circle cx="826" cy="509" r="1" fill="#77e9ed" opacity="0.30" />
      <circle cx="593" cy="385" r="2" fill="#e7ff54" opacity="0.30" />
      <circle cx="197" cy="39" r="3" fill="#77e9ed" opacity="0.24" />
      <circle cx="800" cy="167" r="1.5" fill="#77e9ed" opacity="0.36" />
      <circle cx="610" cy="668" r="1" fill="#e7ff54" opacity="0.15" />
      <circle cx="396" cy="641" r="2" fill="#77e9ed" opacity="0.15" />
      <circle cx="540" cy="484" r="2" fill="#77e9ed" opacity="0.39" />
      <circle cx="299" cy="276" r="1" fill="#e7ff54" opacity="0.36" />
      <circle cx="98" cy="235" r="1.5" fill="#77e9ed" opacity="0.49" />
      <circle cx="954" cy="561" r="2" fill="#77e9ed" opacity="0.32" />
      <circle cx="185" cy="93" r="1" fill="#e7ff54" opacity="0.25" />
      <circle cx="1232" cy="121" r="2" fill="#77e9ed" opacity="0.22" />
      <circle cx="330" cy="311" r="2" fill="#77e9ed" opacity="0.16" />
      <circle cx="909" cy="500" r="1" fill="#e7ff54" opacity="0.32" />
      <circle cx="386" cy="52" r="2" fill="#77e9ed" opacity="0.47" />
      <circle cx="492" cy="590" r="1" fill="#77e9ed" opacity="0.16" />
      <circle cx="778" cy="312" r="1.5" fill="#e7ff54" opacity="0.27" />
      <circle cx="985" cy="339" r="1.5" fill="#77e9ed" opacity="0.35" />
      <circle cx="998" cy="661" r="2" fill="#77e9ed" opacity="0.16" />
      <circle cx="102" cy="361" r="2" fill="#e7ff54" opacity="0.14" />
      <circle cx="1050" cy="73" r="3" fill="#77e9ed" opacity="0.14" />
      <circle cx="967" cy="581" r="2" fill="#77e9ed" opacity="0.48" />
      <circle cx="1038" cy="417" r="1" fill="#e7ff54" opacity="0.39" />
      <circle cx="246" cy="171" r="1.5" fill="#77e9ed" opacity="0.50" />
      <circle cx="986" cy="273" r="1.5" fill="#77e9ed" opacity="0.22" />
      <circle cx="77" cy="347" r="3" fill="#e7ff54" opacity="0.50" />
    </svg>
  )
})

const artwork = {
  opening: OpeningArtwork,
  lobby: LobbyArtwork,
  round: RoundArtwork,
  question: QuestionArtwork,
  results: RevealArtwork,
  leaderboard: LeaderboardArtwork,
  winner: WinnerArtwork,
  closing: ClosingArtwork,
  content: RoundArtwork,
}

export const OriginalArtwork = memo(function OriginalArtwork({
  scene,
}: {
  scene: NumberQuestScene
}) {
  const Artwork = artwork[scene]

  return <Artwork />
})
