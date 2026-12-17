import { useLayoutEffect, useRef } from "react"

// The iframe's own paint pass starts after the snapshot arrives. Carry its
// trailing edge across the otherwise empty interval before the first paint.
export function AtelierBrush({
  ready = false,
  reducedMotion = false,
}: {
  ready?: boolean
  reducedMotion?: boolean
}) {
  const paint = useRef<SVGSVGElement>(null)
  useLayoutEffect(() => {
    const layer = paint.current

    if (!layer || !ready || reducedMotion) {
      return
    }

    const pass = layer.animate(
      [
        { transform: "translate3d(0,0,0)" },
        { transform: "translate3d(100%,0,0)" },
      ],
      {
        delay: 65,
        duration: 490,
        easing: "cubic-bezier(.32,0,.26,1)",
        fill: "backwards",
      },
    )

    return () => pass.cancel()
  }, [ready, reducedMotion])

  return (
    <div
      aria-hidden="true"
      data-atelier-brush={ready ? "reveal" : "hold"}
      style={{
        position: "absolute",
        inset: 0,
        overflow: "hidden",
        pointerEvents: "none",
        zIndex: 3,
      }}
    >
      <svg
        ref={paint}
        viewBox="0 0 2000 900"
        preserveAspectRatio="none"
        style={{
          position: "absolute",
          left: "-25%",
          width: "125.2%",
          height: "100%",
          top: 0,
          transform: ready ? "translate3d(100%,0,0)" : "none",
        }}
      >
        <path
          fill="#f6ceba"
          d="M350 0H2000V900H0L86 850L32 854L143 783L55 812L125 746L91 748Q224 635 152 622L225 551L134 571L245 493L185 501L232 466L153 478L243 397Q274 349 205 361L303 293L274 280L333 218L238 243L330 167L277 171L370 65L297 78Z"
        />
        <path
          fill="#c44374"
          opacity=".54"
          d="M730 0H2000V900H205L375 732L311 751Q543 552 510 423L615 350L537 355Q708 172 730 0Z"
        />
        <path
          fill="#f6ceba"
          d="M2000 0V900H940Q1120 726 1340 571L1250 593L1500 414L1420 425Q1720 229 1780 0Z"
        />
        <path
          fill="none"
          stroke="#fff0d1"
          strokeWidth="13"
          opacity=".86"
          d="M740 -20Q620 385 224 930M806 40Q713 270 578 414M1870 -20Q1710 370 1030 925"
        />
        <path
          fill="none"
          stroke="#cf922d"
          strokeWidth="5"
          d="M640 0Q475 490 135 925M1710 0Q1500 412 870 925"
        />
      </svg>
    </div>
  )
}
