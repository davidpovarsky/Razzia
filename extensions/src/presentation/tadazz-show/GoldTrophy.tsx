import { useEffect, useRef } from "react"

type Point = [number, number, number]
interface Face {
  vertices: Point[]
  normal: Point
  dark?: boolean
}
const TAU = Math.PI * 2

function unit(x: number, y: number, z: number): Point {
  const length = Math.hypot(x, y, z) || 1

  return [x / length, y / length, z / length]
}

// Closed, hollow lathed cup, turned stem and stepped pedestal. All surfaces
// are genuine 3D geometry, not a flat icon or a rotated photograph.
function trophyMesh(): Face[] {
  const faces: Face[] = []
  const profile = [
    [0, -1.18],
    [0.46, -1.18],
    [0.52, -1.12],
    [0.52, -0.96],
    [0.47, -0.91],
    [0.39, -0.88],
    [0.39, -0.82],
    [0.28, -0.78],
    [0.16, -0.67],
    [0.13, -0.46],
    [0.18, -0.35],
    [0.31, -0.24],
    [0.39, -0.16],
    [0.46, -0.03],
    [0.53, 0.13],
    [0.59, 0.31],
    [0.64, 0.51],
    [0.68, 0.72],
    [0.71, 0.89],
    [0.77, 0.94],
    [0.78, 0.99],
    [0.75, 1.035],
    [0.67, 1.035],
    [0.64, 0.99],
    [0.65, 0.89],
    [0.6, 0.68],
    [0.55, 0.48],
    [0.48, 0.28],
    [0.4, 0.1],
    [0.3, -0.03],
    [0.17, -0.1],
    [0, -0.12],
  ]
  const sides = 48
  const point = (radius: number, y: number, a: number): Point => [
    radius * Math.cos(a),
    y,
    radius * Math.sin(a),
  ]
  for (let row = 0; row < profile.length - 1; row += 1) {
    const [r, y] = profile[row]
    const [r2, y2] = profile[row + 1]
    for (let i = 0; i < sides; i += 1) {
      const a = (i * TAU) / sides
      const b = ((i + 1) * TAU) / sides
      const mid = (a + b) / 2
      faces.push({
        vertices: [
          point(r, y, a),
          point(r2, y2, a),
          point(r2, y2, b),
          point(r, y, b),
        ],
        normal: unit(
          (y2 - y) * Math.cos(mid),
          r - r2,
          (y2 - y) * Math.sin(mid),
        ),
        dark: row === 2,
      })
    }
  }
  // Two curved, round-section handles, joined to the bowl at both ends.
  const rings = 24,
    ringSides = 10
  for (const side of [-1, 1]) {
    const sample = (t: number, a: number): { p: Point; n: Point } => {
      const x = side * (0.42 + 0.12 * (1 + Math.cos(t)) + 0.53 * Math.sin(t))
      const y = 0.53 + 0.42 * Math.cos(t)
      const dx = side * (-0.12 * Math.sin(t) + 0.53 * Math.cos(t))
      const dy = -0.42 * Math.sin(t)
      const [nx, ny] = unit(-dy, dx, 0)
      const n = unit(nx * Math.cos(a), ny * Math.cos(a), Math.sin(a))
      const thickness = 0.067 + 0.015 * Math.sin(t)

      return {
        p: [x + n[0] * thickness, y + n[1] * thickness, n[2] * thickness],
        n,
      }
    }
    for (let j = 0; j < rings; j += 1) {
      const t = (j * Math.PI) / rings
      const next = ((j + 1) * Math.PI) / rings
      for (let i = 0; i < ringSides; i += 1) {
        const a = (i * TAU) / ringSides
        const b = ((i + 1) * TAU) / ringSides
        faces.push({
          vertices: [
            sample(t, a).p,
            sample(next, a).p,
            sample(next, b).p,
            sample(t, b).p,
          ],
          normal: sample((t + next) / 2, (a + b) / 2).n,
        })
      }
    }
  }

  return faces
}
const mesh = trophyMesh()

function render(
  ctx: CanvasRenderingContext2D,
  {
    width,
    height,
    angle,
    polished,
  }: { width: number; height: number; angle: number; polished: boolean },
) {
  ctx.clearRect(0, 0, width, height)
  const c = Math.cos(angle),
    s = Math.sin(angle)
  const tilt = 0.2
  const ct = Math.cos(tilt),
    st = Math.sin(tilt)
  const rotate = ([x, y, z]: Point): Point => {
    const z2 = -x * s + z * c

    return [x * c + z * s, y * ct - z2 * st, y * st + z2 * ct]
  }
  const scale = Math.min(width / 2.8, height / 2.72)
  const project = ([x, y, z]: Point) => {
    const p = 5.5 / (5.5 - z)

    return [width / 2 + x * scale * p, height / 2 - y * scale * p]
  }
  const visible = mesh
    .flatMap(({ vertices, normal, dark }) => {
      const n = rotate(normal)
      const v = vertices.map(rotate)
      const center = v.reduce<Point>(
        (a, p) => [
          a[0] + p[0] / v.length,
          a[1] + p[1] / v.length,
          a[2] + p[2] / v.length,
        ],
        [0, 0, 0],
      )
      const eye = unit(-center[0], -center[1], 5.5 - center[2])

      if (n[0] * eye[0] + n[1] * eye[1] + n[2] * eye[2] <= 0) {
        return []
      }

      // Bright studio-panel reflections and a tight specular highlight make the
      // gold appear metallic instead of yellow plastic.
      const key = Math.max(0, n[0] * -0.57 + n[1] * 0.57 + n[2] * 0.59)
      const fill = Math.max(0, n[0] * 0.84 + n[1] * 0.22 + n[2] * 0.49)
      const panel = Math.max(0, n[0] * -0.32 + n[1] * 0.37 + n[2] * 0.872) ** 12
      const spec = Math.max(0, n[0] * 0.52 + n[1] * 0.2 + n[2] * 0.83) ** 34
      const shine = Math.min(
        1,
        0.13 +
          0.5 * key +
          0.16 * fill +
          0.3 * panel +
          0.28 * spec +
          (polished ? 0.04 + 0.25 * panel + 0.38 * spec : 0),
      )
      // Reflected studio strips travel over the turned bowl as it rotates.
      // The gold body stays saturated; only the narrow reflections approach white.
      const facing = n[0] * eye[0] + n[1] * eye[1] + n[2] * eye[2]
      const reflectionX = 2 * facing * n[0] - eye[0]
      const reflectionZ = 2 * facing * n[2] - eye[2]
      const reflectedAngle = Math.atan2(reflectionX, reflectionZ)
      const strips =
        Math.exp(-(((reflectedAngle + 0.55) / 0.12) ** 2)) +
        0.65 * Math.exp(-(((reflectedAngle - 0.9) / 0.08) ** 2))
      const gloss = Math.min(0.92, strips * 0.72 + spec * 0.68)
      const gold = [112 + 138 * shine, 48 + 157 * shine, 6 + 47 * shine]
      const reflected = gold.map(
        (channel, index) =>
          channel + ([255, 248, 215][index] - channel) * gloss,
      )
      let color = [105 + 150 * shine, 49 + 185 * shine, 7 + 166 * shine]

      if (dark) {
        color = [19 + 45 * shine, 15 + 36 * shine, 24 + 29 * shine]
      } else if (polished) {
        color = reflected
      }

      return [
        {
          v,
          depth: center[2],
          color: `rgb(${color.map(Math.round).join(",")})`,
        },
      ]
    })
    .sort((a, b) => a.depth - b.depth)
  for (const face of visible) {
    const points = face.v.map(project)
    ctx.beginPath()
    ctx.moveTo(points[0][0], points[0][1])
    for (const p of points.slice(1)) {
      ctx.lineTo(p[0], p[1])
    }
    ctx.closePath()
    ctx.fillStyle = face.color
    ctx.strokeStyle = face.color
    ctx.lineWidth = 0.5
    ctx.fill()
    ctx.stroke()
  }
}

// Small dependency-free 3D model: perspective, depth sorting, hollow geometry,
// curved handles and dynamic metallic shading. Stops when paused or off screen.
export function GoldTrophy({
  paused,
  polished = false,
  className = "homepage-show-trophy",
}: {
  paused: boolean
  polished?: boolean
  className?: string
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const angle = useRef(0.35)
  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext("2d")

    if (!canvas || !ctx) {
      return
    }

    const motion = window.matchMedia("(prefers-reduced-motion: reduce)")
    let frame = 0
    let previous = 0
    let lastDraw = -Infinity
    const draw = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const width = Math.max(1, Math.round(canvas.clientWidth * dpr))
      const height = Math.max(1, Math.round(canvas.clientHeight * dpr))

      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width
        canvas.height = height
      }

      render(ctx, { width, height, angle: angle.current, polished })
      canvas.dataset.angle = angle.current.toFixed(3)
    }
    const tick = (now: number) => {
      if (!document.hidden && !motion.matches && previous) {
        angle.current =
          (angle.current + (Math.min(now - previous, 80) * TAU) / 4400) % TAU
      }

      previous = now

      if (!document.hidden && now - lastDraw >= 30) {
        draw()
        lastDraw = now
      }

      if (!paused && !motion.matches && !document.hidden) {
        frame = requestAnimationFrame(tick)
      }
    }
    const synchronizeMotion = () => {
      cancelAnimationFrame(frame)
      previous = 0
      draw()

      if (!paused && !motion.matches && !document.hidden) {
        frame = requestAnimationFrame(tick)
      }
    }
    const observer = new ResizeObserver(draw)
    observer.observe(canvas)
    motion.addEventListener("change", synchronizeMotion)
    document.addEventListener("visibilitychange", synchronizeMotion)
    synchronizeMotion()

    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      motion.removeEventListener("change", synchronizeMotion)
      document.removeEventListener("visibilitychange", synchronizeMotion)
    }
  }, [paused, polished])

  return (
    <canvas
      ref={ref}
      className={className}
      data-model="rotating-gold-cup"
      data-polished={polished}
      aria-hidden="true"
    />
  )
}
