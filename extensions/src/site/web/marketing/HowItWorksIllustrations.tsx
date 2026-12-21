import { useId } from "react"

type Illustration = "choose" | "edit" | "join" | "show"

/** Original explanatory artwork: recognisable equipment, not decorative icons. */
export function HowItWorksIllustration({ kind }: { kind: Illustration }) {
  const id = useId()

  return (
    <svg
      viewBox="0 0 320 200"
      className="how-it-works-illustration"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={id + "-stage"} x2="1" y2="1">
          <stop stopColor="#45218a" />
          <stop offset="1" stopColor="#170936" />
        </linearGradient>
        <linearGradient id={id + "-gold"} x2="1" y2="1">
          <stop stopColor="#fff1b4" />
          <stop offset=".55" stopColor="#e9ba50" />
          <stop offset="1" stopColor="#a96925" />
        </linearGradient>
      </defs>
      <ellipse
        cx="160"
        cy="178"
        rx="136"
        ry="12"
        fill="#090513"
        opacity=".55"
      />
      {(kind === "choose" || kind === "edit") && (
        <g>
          <rect x="30" y="20" width="260" height="148" rx="13" fill="#b5a8c7" />
          <rect x="36" y="26" width="248" height="136" rx="8" fill="#fbf8ff" />
          <rect x="36" y="26" width="248" height="18" rx="7" fill="#e3dbee" />
          <circle cx="45" cy="35" r="2.5" fill="#927eaa" />
          <circle cx="53" cy="35" r="2.5" fill="#927eaa" />
          <rect x="244" y="30" width="31" height="10" rx="5" fill="#e5ff37" />
          <rect x="42" y="50" width="37" height="106" rx="3" fill="#efe9f6" />
          {[0, 1, 2].map((i) => (
            <g key={i}>
              <rect
                x="47"
                y={56 + i * 32}
                width="27"
                height="24"
                rx="3"
                fill="#422175"
              />
              <rect
                x="51"
                y={61 + i * 32}
                width="19"
                height="4"
                rx="2"
                fill="#c3a8e8"
              />
              <rect
                x="51"
                y={69 + i * 32}
                width="8"
                height="6"
                rx="2"
                fill="#8956c4"
              />
              <rect
                x="61"
                y={69 + i * 32}
                width="9"
                height="6"
                rx="2"
                fill="#8956c4"
              />
            </g>
          ))}
          <rect
            x="86"
            y="61"
            width="146"
            height="84"
            rx="6"
            fill={"url(#" + id + "-stage)"}
          />
          <path
            d="M86 65L112 61 139 145 118 145Z"
            fill="#7663df"
            opacity=".23"
          />
          <rect
            x="99"
            y="72"
            width="120"
            height="25"
            rx="5"
            fill="#583091"
            stroke="#9467ca"
          />
          <rect x="115" y="82" width="88" height="4" rx="2" fill="#fff2df" />
          {[0, 1, 2, 3].map((i) => (
            <rect
              key={i}
              x={99 + (i % 2) * 61}
              y={105 + Math.floor(i / 2) * 16}
              width="58"
              height="13"
              rx="3"
              fill="#7449af"
            />
          ))}
          <rect x="239" y="50" width="39" height="106" rx="3" fill="#f1ecf8" />
          {[0, 1, 2, 3, 4].map((i) => (
            <rect
              key={i}
              x="243"
              y={58 + i * 18}
              width="31"
              height="12"
              rx="3"
              fill={i === 0 ? "#fdf9ff" : "#fff"}
              stroke={i === 0 ? "#8351ce" : "#ded5ed"}
            />
          ))}
          <path
            d="M208 86l5 22 5-8 10-3z"
            fill="#fff"
            stroke="#2d164f"
            strokeWidth="1.5"
          />
          <path d="M12 168h296l-13 12H25z" fill="#a99aba" />
          <path d="M135 168h50l-7 5h-36z" fill="#655575" />
        </g>
      )}
      {kind === "choose" && (
        <g transform="translate(185 42) rotate(8)">
          <rect
            width="88"
            height="59"
            rx="8"
            fill="#25123e"
            stroke="#e7ff37"
            strokeWidth="2.5"
          />
          <rect x="8" y="8" width="72" height="30" rx="4" fill="#7145c5" />
          <path
            d="M40 14l4 7 8 1-6 5 2 8-8-4-7 4 1-8-6-5 8-1z"
            fill="#e7ff37"
          />
          <rect x="8" y="43" width="48" height="4" rx="2" fill="#e5d9fa" />
          <circle cx="75" cy="50" r="11" fill="#e7ff37" />
          <path
            d="M70 50l4 4 6-8"
            fill="none"
            stroke="#241336"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
        </g>
      )}
      {kind === "edit" && (
        <g transform="translate(221 108) rotate(-32)">
          <rect
            x="-5"
            y="-5"
            width="66"
            height="22"
            rx="10"
            fill="#10091b"
            opacity=".35"
          />
          <rect width="48" height="13" rx="3" fill="#e7ff37" />
          <path d="M48 0l15 6.5L48 13z" fill="#ffe9c0" />
          <path d="M59 4.5l4 2-4 2z" fill="#512a75" />
          <rect width="9" height="13" rx="3" fill="#e68dff" />
        </g>
      )}
      {kind === "join" && (
        <g>
          <g transform="rotate(-9 119 100)">
            <rect
              x="63"
              y="13"
              width="110"
              height="170"
              rx="19"
              fill="#302343"
              stroke="#b7a8cf"
              strokeWidth="3"
            />
            <rect x="76" y="30" width="84" height="48" rx="6" fill="#150e28" />
            <path
              d="M101 42q-5 4 1 14t14 8l4-6-7-5-4 3-5-6 2-5z"
              fill="#e5ff37"
            />
            <rect x="122" y="45" width="23" height="4" rx="2" fill="#ad99c9" />
            <rect x="123" y="54" width="20" height="4" rx="2" fill="#e5ff37" />
            {["1", "2", "3", "4", "5", "6", "7", "8", "9", "*", "0", "#"].map(
              (n, i) => (
                <g key={n}>
                  <rect
                    x={76 + (i % 3) * 29}
                    y={86 + Math.floor(i / 3) * 20}
                    width="25"
                    height="17"
                    rx="5"
                    fill={i === 4 ? "#e5ff37" : "#504065"}
                  />
                  <text
                    x={88.5 + (i % 3) * 29}
                    y={98 + Math.floor(i / 3) * 20}
                    fontSize="11"
                    fontWeight="650"
                    textAnchor="middle"
                    fill={i === 4 ? "#211333" : "#fff"}
                  >
                    {n}
                  </text>
                </g>
              ),
            )}
          </g>
          <g transform="rotate(10 209 100)">
            <rect
              x="171"
              y="23"
              width="83"
              height="151"
              rx="13"
              fill="#dfd4ed"
              stroke="#b8a9cd"
              strokeWidth="2"
            />
            <rect
              x="177"
              y="31"
              width="71"
              height="135"
              rx="8"
              fill="#291641"
            />
            <rect x="200" y="36" width="25" height="4" rx="2" fill="#786490" />
            <circle cx="212.5" cy="86" r="23" fill="#553480" />
            <path
              d="M199 86l9 9 17-19"
              fill="none"
              stroke="#e5ff37"
              strokeWidth="5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <rect
              x="192"
              y="119"
              width="41"
              height="5"
              rx="2.5"
              fill="#ded0f3"
            />
            <rect
              x="191"
              y="137"
              width="43"
              height="14"
              rx="7"
              fill="#e5ff37"
            />
          </g>
          <path
            d="M42 43q-18 12-10 35M30 29q-27 22-15 56"
            fill="none"
            stroke="#e5ff37"
            strokeWidth="3"
            strokeLinecap="round"
          />
        </g>
      )}
      {kind === "show" && (
        <g>
          <path d="M62 20v-10M258 20v-10" stroke="#b6a6ce" strokeWidth="3" />
          <rect x="28" y="18" width="264" height="149" rx="5" fill="#bfb0d0" />
          <rect
            x="34"
            y="24"
            width="252"
            height="137"
            fill={"url(#" + id + "-stage)"}
          />
          <path
            d="M34 24h44l54 137H99zM286 24h-44l-54 137h33z"
            fill="#be95f5"
            opacity=".14"
          />
          <ellipse
            cx="160"
            cy="147"
            rx="108"
            ry="10"
            fill="#7550bd"
            opacity=".5"
          />
          <rect
            x="101"
            y="132"
            width="118"
            height="22"
            rx="5"
            fill="#58348b"
            stroke="#d5af66"
          />
          <rect x="118" y="119" width="84" height="16" rx="4" fill="#744aa2" />
          <path
            d="M134 49h52v21c0 20-14 31-26 31s-26-11-26-31z"
            fill={"url(#" + id + "-gold)"}
          />
          <path
            d="M134 57h-14q-9 27 19 28M186 57h14q9 27-19 28"
            stroke="#efc762"
            strokeWidth="5"
            fill="none"
            strokeLinecap="round"
          />
          <path d="M156 99h8v19h15v6h-38v-6h15z" fill="#e9bb59" />
          <path
            d="M160 58l4 8 9 1-7 6 2 9-8-5-8 5 2-9-7-6 9-1z"
            fill="#fff5c4"
          />
          {[
            [49, 43],
            [76, 73],
            [103, 35],
            [235, 43],
            [265, 76],
            [221, 94],
            [56, 126],
            [260, 134],
            [111, 104],
          ].map(([x, y], i) => (
            <rect
              key={i}
              x={x}
              y={y}
              width="5"
              height="11"
              rx="1.5"
              fill={["#e5ff37", "#d575ed", "#eec95d", "#7d90ff"][i % 4]}
              transform={"rotate(" + i * 37 + " " + x + " " + y + ")"}
            />
          ))}
          <rect x="23" y="16" width="274" height="9" rx="4" fill="#c0b1d2" />
          <rect x="23" y="160" width="274" height="7" rx="3" fill="#c0b1d2" />
          <g transform="translate(41 110) rotate(-8 22 40)">
            <rect
              width="44"
              height="78"
              rx="9"
              fill="#34214f"
              stroke="#cfb5ee"
              strokeWidth="2.5"
            />
            <rect x="6" y="8" width="32" height="22" rx="3" fill="#10091e" />
            <path
              d="M15 18l5 5 10-11"
              fill="none"
              stroke="#e7ff37"
              strokeWidth="3.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {Array.from({ length: 12 }, (_, i) => (
              <rect
                key={i}
                x={6 + (i % 3) * 11}
                y={36 + Math.floor(i / 3) * 8.5}
                width="9"
                height="7"
                rx="2"
                fill={i === 0 ? "#e7ff37" : "#7b609e"}
              />
            ))}
          </g>
        </g>
      )}
    </svg>
  )
}
