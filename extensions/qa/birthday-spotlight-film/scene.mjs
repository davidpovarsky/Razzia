/**
 * Layers, lights and movement of "In the Spotlight", in linear light.
 *
 * All positions are pixels of the supplied 1672 x 941 reference frame. A new
 * frame needs only these outlines measured again; the lighting follows them.
 */
export const W = 1920
export const H = 1080
export const FPS = 24
export const FRAMES = 96
export const SW = 1672
export const SH = 941

const TAU = Math.PI * 2
const clamp = (value, low = 0, high = 1) => Math.min(high, Math.max(low, value))
const smooth = (low, high, value) => {
  const x = clamp((value - low) / (high - low))

  return x * x * (3 - 2 * x)
}
const mix = (a, b, amount) => a + (b - a) * amount
const toLinear = Float32Array.from({ length: 256 }, (_, index) => {
  const value = index / 255

  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
})
const encodeTable = Float32Array.from({ length: 4097 }, (_, index) => {
  const value = index / 4096

  return (
    255 *
    (value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055)
  )
})

function random(seed) {
  let state = seed >>> 0

  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let value = Math.imul(state ^ (state >>> 15), 1 | state)
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value

    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

function boxBlur(plane, width, height, radius) {
  const out = new Float32Array(plane.length)
  const pass = (from, to, count, stride, lines, step) => {
    for (let line = 0; line < lines; line += 1) {
      const start = line * step
      let sum = 0

      for (let i = -radius; i <= radius; i += 1) {
        sum += from[start + clamp(i, 0, count - 1) * stride]
      }

      for (let i = 0; i < count; i += 1) {
        to[start + i * stride] = sum / (radius * 2 + 1)
        sum +=
          from[start + Math.min(count - 1, i + radius + 1) * stride] -
          from[start + Math.max(0, i - radius) * stride]
      }
    }
  }
  pass(plane, out, width, 1, height, width)
  pass(out, plane, height, width, width, 1)
}

/** Outer silhouette of the marquee star, including its gold side walls. */
const starOutline = [
  [1304.5, 72.5],
  [1366.7, 113],
  [1395.7, 281.5],
  [1601, 252],
  [1653.7, 287],
  [1441, 472.5],
  [1496, 728],
  [1434, 736],
  [1263.5, 605.5],
  [1112.5, 705.5],
  [1026, 710.5],
  [1119.5, 471],
  [1005, 358],
  [1187.5, 316.7],
]
/** The opening in its middle, where the curtain shows through. */
const starOpening = [
  [1255.5, 379],
  [1290, 298.7],
  [1298, 349],
  [1340, 368.7],
  [1405, 361.7],
  [1318.7, 435.7],
  [1341, 565],
  [1273, 515.7],
  [1232, 507.5],
  [1183.7, 540],
  [1216, 461],
  [1149, 398.7],
]
/** The lit front face; everything behind it is side wall. */
const starFace = [
  [1304.5, 72.5],
  [1346, 290.5],
  [1601, 252],
  [1376, 450.5],
  [1434, 736],
  [1224.5, 575],
  [1026, 710.5],
  [1119.5, 471],
  [1005, 358],
  [1187.5, 316.7],
]
/** Balloons as [centre x, half width, top, widest y, bottom, tip x]. */
const balloons = [
  {
    root: 652,
    eggs: [
      [25, 34, 249, 286, 335, 25],
      [100.7, 63.6, 249, 317, 402.5, 95],
      [26, 67, 314, 377, 477, 29],
      [115.4, 54.8, 417, 468, 547, 97],
    ],
    extra: [
      [
        [34, 452],
        [66, 452],
        [66, 499],
        [54, 496],
        [38, 478],
      ],
      [
        [84, 398],
        [101, 398],
        [97, 428],
        [84, 428],
      ],
    ],
    strings: [0, 474, 114, 652],
    phase: 0,
  },
  {
    root: 640,
    eggs: [
      [1653, 64, 334, 387, 462, 1650],
      [1652, 50, 483, 533, 587, 1637],
      [1589.7, 54.8, 400, 456, 535, 1591],
    ],
    strings: [1566, 532, 1660, 640],
    phase: 0.37,
  },
]
/** Hanging stars: their thread alone lies above `body`. */
const hangers = [
  {
    box: [187, 56, 294, 263],
    body: 150,
    pivot: [244, 50],
    swing: 2.6,
    phase: 0,
  },
  {
    box: [291, 36, 365, 165],
    body: 87,
    pivot: [330, 32],
    swing: 3.2,
    phase: 0.4,
  },
  {
    box: [1393, 44, 1459, 139],
    body: 73,
    pivot: [1426, 40],
    swing: 3.4,
    phase: 0.7,
  },
  {
    box: [1464, 76, 1535, 223],
    body: 151,
    pivot: [1498, 72],
    swing: 2.8,
    phase: 0.2,
  },
]
const ribbon = [
  [-4, 668],
  [70, 718],
  [150, 772],
  [250, 800],
  [400, 815],
  [520, 812],
  [580, 800],
  [640, 757],
  [700, 698],
  [780, 676],
  [870, 690],
  [940, 650],
  [1040, 648],
  [1040, 692],
  [960, 704],
  [880, 716],
  [800, 750],
  [720, 798],
  [640, 818],
  [480, 831],
  [380, 834],
  [250, 828],
  [170, 835],
  [100, 835],
  [40, 818],
  [-4, 798],
]
/** Where the ribbon passes behind the star: top, bottom, start, direction. */
const ribbonEnds = [
  [646, 696, 1000, 1],
  [634, 668, 1520, -1],
]
const fixtures = { main: [860, 24], left: [390, 46], middle: [738, -14] }
const starCentre = [1268, 450]

const zoom = (W / SW) * 1.07
const toSource = (x, y) => [
  (x - W / 2) / zoom + SW / 2,
  (y - H / 2) / zoom + SH / 2,
]
const toPicture = (x, y) => [
  (x - SW / 2) * zoom + W / 2,
  (y - SH / 2) * zoom + H / 2,
]

function distanceTo(polygon, x, y) {
  let nearest = Infinity
  let inside = false

  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const [ax, ay] = polygon[j]
    const [bx, by] = polygon[i]
    const ex = bx - ax
    const ey = by - ay
    const t = clamp(((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey))
    const dx = x - ax - ex * t
    const dy = y - ay - ey * t
    nearest = Math.min(nearest, dx * dx + dy * dy)

    if (ay > y !== by > y && x < ax + ((y - ay) / (by - ay)) * ex) {
      inside = !inside
    }
  }

  return inside ? -Math.sqrt(nearest) : Math.sqrt(nearest)
}

function egg([cx, half, top, wide, bottom, tip]) {
  const points = []

  for (let i = 0; i <= 40; i += 1) {
    const angle = Math.PI + (Math.PI * i) / 40
    points.push([
      cx + half * Math.cos(angle),
      wide + (wide - top) * Math.sin(angle),
    ])
  }

  const side = (t) => half * (1 - t ** 2.2) ** 0.88

  for (let i = 1; i <= 24; i += 1) {
    const t = i / 24
    points.push([mix(cx, tip, t * t) + side(t), mix(wide, bottom, t)])
  }

  for (let i = 23; i >= 1; i -= 1) {
    const t = i / 24
    points.push([mix(cx, tip, t * t) - side(t), mix(wide, bottom, t)])
  }

  return points
}

/** Smoothly completes masked pixels from everything around them. */
function complete(image, mask, gold) {
  // Gold beside a cut-out is its own glow: never spread it behind the layer.
  const near = Float32Array.from(mask)
  boxBlur(near, SW, SH, 9)
  let level = { w: SW, h: SH, data: new Float32Array(SW * SH * 4) }

  for (let i = 0; i < SW * SH; i += 1) {
    if (!mask[i] && !(near[i] > 0 && gold[i] > 0.1 && i < SW * 700)) {
      level.data[i * 4] = image[i * 3]
      level.data[i * 4 + 1] = image[i * 3 + 1]
      level.data[i * 4 + 2] = image[i * 3 + 2]
      level.data[i * 4 + 3] = 1
    }
  }

  const levels = [level]

  while (level.w > 2 && level.h > 2) {
    const w = Math.ceil(level.w / 2)
    const h = Math.ceil(level.h / 2)
    const data = new Float32Array(w * h * 4)

    for (let y = 0; y < level.h; y += 1) {
      for (let x = 0; x < level.w; x += 1) {
        const from = (y * level.w + x) * 4
        const to = ((y >> 1) * w + (x >> 1)) * 4

        for (let c = 0; c < 4; c += 1) {
          data[to + c] += level.data[from + c]
        }
      }
    }

    for (let i = 0; i < w * h; i += 1) {
      const weight = data[i * 4 + 3]

      if (weight > 1) {
        for (let c = 0; c < 4; c += 1) {
          data[i * 4 + c] /= weight
        }
      }
    }

    level = { w, h, data }
    levels.push(level)
  }

  for (let n = levels.length - 2; n >= 0; n -= 1) {
    const fine = levels[n]
    const coarse = levels[n + 1]

    for (let y = 0; y < fine.h; y += 1) {
      for (let x = 0; x < fine.w; x += 1) {
        const i = (y * fine.w + x) * 4
        const known = Math.min(1, fine.data[i + 3])

        if (known === 1) {
          continue
        }

        const u = clamp(x / 2 - 0.25, 0, coarse.w - 1)
        const v = clamp(y / 2 - 0.25, 0, coarse.h - 1)
        const ix = Math.min(coarse.w - 2, Math.floor(u))
        const iy = Math.min(coarse.h - 2, Math.floor(v))

        for (let c = 0; c < 3; c += 1) {
          const at = (ax, ay) =>
            coarse.data[((iy + ay) * coarse.w + ix + ax) * 4 + c]
          const guess =
            (at(0, 0) * (1 - u + ix) + at(1, 0) * (u - ix)) * (1 - v + iy) +
            (at(0, 1) * (1 - u + ix) + at(1, 1) * (u - ix)) * (v - iy)
          fine.data[i + c] += guess * (1 - known)
        }

        fine.data[i + 3] = 1
      }
    }
  }

  const out = image.slice()
  const inside = []

  for (let i = SW; i < SW * (SH - 1); i += 1) {
    if (mask[i]) {
      inside.push(i)
    }
  }

  for (let i = 0; i < SW * SH; i += 1) {
    if (mask[i]) {
      for (let c = 0; c < 3; c += 1) {
        out[i * 3 + c] = levels[0].data[i * 4 + c]
      }
    }
  }

  const soft = (i, n, c) =>
    !mask[n] && gold[n] > 0.1 && n < SW * 700 ? out[i * 3 + c] : out[n * 3 + c]

  for (let pass = 0; pass < 60; pass += 1) {
    for (const i of inside) {
      for (let c = 0; c < 3; c += 1) {
        out[i * 3 + c] =
          (soft(i, i - 1, c) +
            soft(i, i + 1, c) +
            soft(i, i - SW, c) +
            soft(i, i + SW, c)) /
          4
      }
    }
  }

  return out
}

const inBalloon = (x, y) =>
  balloons.some(({ eggs }) =>
    eggs.some(
      ([cx, half, top, , bottom]) =>
        Math.abs(x - cx) < half && y > top && y < bottom,
    ),
  )

function findBulbs(image, face) {
  const seen = new Uint8Array(SW * SH)
  const bulbs = []
  const hot = (i) =>
    image[i * 3] > 0.86 && image[i * 3 + 1] > 0.6 && image[i * 3 + 2] > 0.2

  for (let start = 0; start < SW * 700; start += 1) {
    if (seen[start] || !hot(start)) {
      continue
    }

    const stack = [start]
    seen[start] = 1
    const box = [SW, SH, 0, 0]
    let count = 0
    let sx = 0
    let sy = 0

    while (stack.length) {
      const i = stack.pop()
      const x = i % SW
      const y = (i - x) / SW
      count += 1
      sx += x
      sy += y
      box[0] = Math.min(box[0], x)
      box[1] = Math.min(box[1], y)
      box[2] = Math.max(box[2], x)
      box[3] = Math.max(box[3], y)

      for (const n of [i - 1, i + 1, i - SW, i + SW]) {
        if (n >= 0 && n < SW * SH && !seen[n] && hot(n)) {
          seen[n] = 1
          stack.push(n)
        }
      }
    }

    const w = box[2] - box[0] + 1
    const h = box[3] - box[1] + 1
    const x = sx / count
    const y = sy / count

    if (count > 45 && w < 36 && h < 36 && w / h < 1.8 && h / w < 1.8) {
      const star = distanceTo(face, x, y) < -4
      const radius = Math.hypot((x - 836) / 836, (y - 330) / 330)

      const ornament = hangers.some(
        ({ box: [x0, y0, x1, y1] }) => x > x0 && x < x1 && y > y0 && y < y1,
      )

      if (
        star ||
        (radius > 0.93 && y < 330 && x > 0 && !ornament && !inBalloon(x, y))
      ) {
        bulbs.push({ x, y, star })
      }
    }
  }

  return bulbs
}

/**
 * Takes the star's painted glow off the curtain beside it. The glow belongs
 * to the star, so it is added again by the lights instead of staying behind.
 */
function unlit(image) {
  const out = image.slice()

  for (let y = 60; y < 700; y += 1) {
    for (let x = 930; x < 1615; x += 1) {
      const outside = Math.max(
        distanceTo(starOutline, x, y),
        -distanceTo(starOpening, x, y),
      )
      const amount =
        (1 - smooth(16, 74, outside)) *
        (1 - smooth(615, 650, y)) *
        smooth(930, 975, x) *
        (1 - smooth(1560, 1615, x))

      if (amount > 0) {
        const o = (y * SW + x) * 3
        const blue = out[o + 2]
        out[o] = mix(out[o], Math.min(out[o], blue * 0.62), amount)
        out[o + 1] = mix(out[o + 1], Math.min(out[o + 1], blue * 0.6), amount)
      }
    }
  }

  return out
}

/** Continues curtain folds and ribbon ends behind the removed layers. */
function weave(plate, mask) {
  const out = plate.slice()
  const detail = [0, 1, 2].map((c) => {
    const channel = new Float32Array(SW * SH)

    for (let i = 0; i < SW * SH; i += 1) {
      channel[i] = plate[i * 3 + c]
    }

    const soft = channel.slice()
    boxBlur(soft, SW, SH, 13)

    return channel.map((value, i) => value - soft[i])
  })
  /** Average fold just past the end of a removed stretch. */
  const fold = (x, from, step) => {
    const sum = [0, 0, 0]
    let count = 0

    for (let k = 3; k < 24; k += 1) {
      const y = from + k * step
      const i = y * SW + x

      if (y < 30 || y > 655 || mask[i]) {
        break
      }

      // Gold trim is not cloth.
      if (plate[i * 3] > plate[i * 3 + 2] * 1.15 + 0.004) {
        continue
      }

      sum[0] += detail[0][i]
      sum[1] += detail[1][i]
      sum[2] += detail[2][i]
      count += 1
    }

    return count > 4 ? sum.map((value) => value / count) : null
  }

  for (let x = 0; x < SW; x += 1) {
    for (let y = 60; y < 690; y += 1) {
      if (!mask[y * SW + x]) {
        continue
      }

      let end = y

      while (end < 690 && mask[end * SW + x]) {
        end += 1
      }

      const above = fold(x, y - 1, -1)
      const below = fold(x, end, 1)

      if (above || below) {
        for (let v = y; v < end; v += 1) {
          const t = (v - y + 0.5) / (end - y)

          for (let c = 0; c < 3; c += 1) {
            const o = (v * SW + x) * 3 + c
            const value = mix((above ?? below)[c], (below ?? above)[c], t)
            out[o] = Math.max(0, plate[o] + value * (1 - smooth(640, 680, v)))
          }
        }
      }

      y = end
    }
  }

  for (const [top, bottom, start, step] of ribbonEnds) {
    for (let y = top; y < bottom; y += 1) {
      let x = start

      while (!mask[y * SW + x]) {
        x += step
      }

      const from = [0, 1, 2].map((c) => {
        let sum = 0

        for (let k = 9; k < 15; k += 1) {
          sum += out[(y * SW + x - k * step) * 3 + c]
        }

        return sum / 6
      })
      const cover =
        smooth(top, top + 4, y) * (1 - smooth(bottom - 4, bottom, y))

      for (let k = -9; k < 64; k += 1) {
        if (k >= 0 && !mask[y * SW + x + k * step]) {
          break
        }

        for (let c = 0; c < 3; c += 1) {
          const o = (y * SW + x + k * step) * 3 + c
          out[o] = mix(
            out[o],
            from[c],
            cover * smooth(-10, 2, k) * (1 - smooth(34, 64, k)),
          )
        }
      }
    }
  }

  return out
}

export function prepare(pixels) {
  const count = SW * SH
  const image = new Float32Array(count * 3)
  const gold = new Float32Array(count)

  for (let i = 0; i < count; i += 1) {
    for (let c = 0; c < 3; c += 1) {
      image[i * 3 + c] = toLinear[pixels[i * 4 + c]]
    }

    gold[i] = smooth(6, 44, pixels[i * 4] - pixels[i * 4 + 2] * 0.92)
  }

  const removed = new Float32Array(count)
  const layer = () => new Float32Array(count)
  const star = layer()
  const wall = layer()

  for (let y = 62; y < 746; y += 1) {
    for (let x = 995; x < 1664; x += 1) {
      const i = y * SW + x
      const outside = Math.max(
        distanceTo(starOutline, x, y),
        -distanceTo(starOpening, x, y),
      )
      star[i] = clamp(0.5 - (outside + 0.7) / 1.5)
      wall[i] = clamp(distanceTo(starFace, x, y) / 62)

      if (outside < 7) {
        removed[i] = 1
      }
    }
  }

  const clusters = balloons.map((cluster) => {
    const alpha = layer()
    const shapes = cluster.eggs.map(egg)

    if (cluster.extra) {
      shapes.push(...cluster.extra)
    }

    for (let y = 240; y < cluster.root + 1; y += 1) {
      const [left, right] = cluster.root > 645 ? [0, 176] : [1528, SW]

      for (let x = left; x < right; x += 1) {
        const i = y * SW + x
        const outside = Math.min(
          ...shapes.map((shape) => distanceTo(shape, x, y)),
        )
        const [x0, y0, x1, y1] = cluster.strings
        const string =
          x > x0 && x < x1 && y > y0 && y < y1
            ? gold[i] * (1 - smooth(y1 - 26, y1 - 12, y))
            : 0
        const body = clamp(0.5 - (outside + 0.3) / 1.6)
        // The supplied star passes in front of nothing here, never behind.
        alpha[i] = Math.max(body, string) * (1 - star[i])

        if (outside < 3) {
          removed[i] = 1
        } else if (string > 0.04 && y < y1 - 16) {
          for (let k = -2; k <= 2; k += 1) {
            removed[i + k] = 1
            removed[i + k * SW] = 1
          }
        }
      }
    }

    return {
      ...cluster,
      alpha,
      box: cluster.root > 645 ? [0, 240, 180, 654] : [1526, 326, SW, 642],
    }
  })
  const hanging = hangers.map((hanger) => {
    const alpha = layer()
    const [x0, y0, x1, y1] = hanger.box

    for (let y = y0; y < y1; y += 1) {
      for (let x = x0; x < x1; x += 1) {
        const i = y * SW + x

        if (y < hanger.body && Math.abs(x - hanger.pivot[0]) > 4) {
          continue
        }

        alpha[i] = gold[i] * smooth(y0 - 1, y0 + 5, y)

        if (gold[i] > 0.03) {
          for (let ky = -3; ky <= 3; ky += 1) {
            for (let kx = -3; kx <= 3; kx += 1) {
              if (y + ky >= y0) {
                removed[(y + ky) * SW + x + kx] = 1
              }
            }
          }
        }
      }
    }

    return { ...hanger, alpha }
  })
  const plate = weave(complete(unlit(image), removed, gold), removed)
  const silk = layer()

  for (let y = 640; y < 842; y += 1) {
    for (let x = 0; x < 1046; x += 1) {
      const i = y * SW + x
      silk[i] = clamp(0.5 - distanceTo(ribbon, x, y) / 5) * (1 - star[i])
    }
  }

  const wave = silk.slice()
  boxBlur(wave, SW, SH, 14)
  boxBlur(wave, SW, SH, 14)

  const sheen = silk.map((value, i) => value * gold[i])
  const bulbs = findBulbs(image, starFace)

  // How much each star pixel owes to nearby bulbs.
  const starBulbs = bulbs.filter((bulb) => bulb.star)
  const order = starBulbs
    .map((bulb, index) => [
      index,
      // Light climbs from the feet to the top point on both sides.
      (735 - bulb.y) / 600 + 0.06 * Math.sin(bulb.x * 0.05),
    ])
    .sort((a, b) => a[1] - b[1])
  order.forEach(([index], place) => {
    starBulbs[index].order = place / (starBulbs.length - 1)
  })

  return {
    image,
    plate,
    star,
    wall,
    clusters,
    hanging,
    wave,
    sheen,
    gold,
    starBulbs,
    archBulbs: bulbs.filter((bulb) => !bulb.star).sort((a, b) => a.x - b.x),
  }
}

export function createScene({ frame: pixels }) {
  const set = prepare(pixels)
  const next = random(20261222)
  const dust = Array.from({ length: 210 }, () => ({
    x: 60 + next() * 1560,
    y: 30 + next() * 760,
    dx: (next() - 0.5) * 60,
    dy: -10 - next() * 55,
    phase: next(),
    size: 0.9 + next() ** 3 * 2.2,
    light: 0.25 + next() * 0.9,
    beat: 1 + Math.floor(next() * 3),
  }))
  const confetti = Array.from({ length: 95 }, () => ({
    x: 160 + next() * 1490,
    y: -60 + next() * 700,
    dx: (next() - 0.5) * 80,
    dy: 190 + next() * 170,
    // Released once the star is lit; every piece has gone before the loop.
    born: 0.56 + next() * 0.16,
    w: 3.5 + next() * 4.5,
    h: 8 + next() * 8,
    turn: next() * TAU,
    spin: (next() < 0.5 ? -1 : 1) * (1 + next() * 1.4),
    flip: 2 + next() * 3,
  }))
  const sparks = Array.from({ length: 1700 }, () => {
    const u = next() ** 0.9
    const lane = next() < 0.72 ? 1 : -1

    return {
      u,
      lane,
      off: (next() + next() + next() - 1.5) * 42,
      up: (next() + next() - 1) * 30,
      life: 0.12 + next() * 0.2,
      size: 0.9 + next() ** 4 * 3,
      light: 0.6 + next() * 1.7,
      beat: 5 + next() * 9,
      fall: 8 + next() * 46,
      phase: next() * TAU,
    }
  })
  const perimeter = []

  starFace.forEach((from, index) => {
    const to = starFace[(index + 1) % starFace.length]
    const length = Math.hypot(to[0] - from[0], to[1] - from[1])

    for (let step = 0; step < length; step += 2) {
      perimeter.push([
        mix(from[0], to[0], step / length),
        mix(from[1], to[1], step / length),
      ])
    }
  })

  /** Two sparkling strands climb around the star like a helix. */
  const helix = (u, lane) => {
    const angle = lane * (u * TAU * 1.35) + (lane > 0 ? 2.7 : 0.4)
    const reach = 330 - 215 * u

    return {
      x: starCentre[0] + 30 + Math.cos(angle) * reach,
      y: 700 - u * 610 + Math.sin(angle) * (64 - 40 * u),
      front: Math.sin(angle) > 0,
    }
  }

  return function render(frame) {
    const p = (((frame % FRAMES) + FRAMES) % FRAMES) / FRAMES
    const image = new Float32Array(W * H * 3)
    const slide = 46 * Math.sin(TAU * p)
    const lift = 8 * (Math.sin(TAU * p + 0.7) - Math.sin(0.7))
    const push = 0.072 * (0.5 - 0.5 * Math.cos(TAU * p))
    /** Moves a frame position to the picture for its distance. */
    const project = (x, y, depth) => {
      const [px, py] = toPicture(x, y)
      const scale = 1 + push * depth

      return [
        W / 2 + (px - W / 2) * scale + slide * depth,
        H / 2 + (py - H / 2) * scale + lift * depth,
      ]
    }
    const invert = (x, y, depth) => {
      const scale = 1 + push * depth

      return toSource(
        W / 2 + (x - W / 2 - slide * depth) / scale,
        H / 2 + (y - H / 2 - lift * depth) / scale,
      )
    }

    // House lights dip, the spotlight searches, the star answers.
    const dark = smooth(0.05, 0.17, p) * (1 - smooth(0.5, 0.74, p))
    const house = 1 - 0.56 * dark
    const beamOn =
      smooth(0.09, 0.17, p) * (1 - 0.72 * smooth(0.74, 0.98, p)) +
      0.28 * (1 - smooth(0.02, 0.12, p))
    const travel = smooth(0.13, 0.47, p)
    const settle =
      p > 0.47 && p < 0.66
        ? Math.sin(((p - 0.47) / 0.19) * TAU) * 16 * (1 - (p - 0.47) / 0.19)
        : 0
    const aim = [
      mix(300, starCentre[0], p < 0.11 ? 1 : travel) + settle,
      p < 0.11 ? 640 : mix(760, 640, travel),
    ]
    const landed = smooth(0.4, 0.49, p) + (1 - smooth(0.05, 0.13, p))
    const bulbLevel = (bulb) => {
      const lightAt = 0.475 + bulb.order * 0.15
      const out = smooth(
        0.06 + (1 - bulb.order) * 0.05,
        0.13 + (1 - bulb.order) * 0.05,
        p,
      )
      const lit = p < 0.3 ? 1 - out : smooth(lightAt, lightAt + 0.018, p)
      const pop = p > lightAt ? 0.55 * Math.exp(-(p - lightAt) / 0.035) : 0
      const chase =
        1 +
        0.13 * Math.sin(TAU * (3 * p - bulb.order * 2.5)) +
        0.05 * Math.sin(TAU * 7 * p + bulb.x)

      return lit * chase + pop
    }
    const levels = set.starBulbs.map(bulbLevel)
    const starLight =
      levels.reduce((sum, value) => sum + value, 0) / levels.length

    const depthAt = (x, y) => {
      const side = smooth(400, 740, Math.abs(x - 836))
      const near = smooth(690, 940, y)
      const base =
        0.28 + 0.26 * Math.max(side, 1 - smooth(20, 190, y)) * (1 - near)
      const stage = smooth(700, 940, x) * smooth(640, 716, y) * (1 - near)

      return mix(mix(base, 1.02, near), 0.62, stage)
    }
    const sample = (data, stride, u, v, out) => {
      const ix = Math.floor(u)
      const iy = Math.floor(v)
      const wx = catmull(u - ix)
      const wy = catmull(v - iy)

      for (let c = 0; c < stride; c += 1) {
        out[c] = 0
      }

      for (let j = 0; j < 4; j += 1) {
        const row = clamp(iy + j - 1, 0, SH - 1) * SW

        for (let i = 0; i < 4; i += 1) {
          const q = (row + clamp(ix + i - 1, 0, SW - 1)) * stride
          const weight = wx[i] * wy[j]

          for (let c = 0; c < stride; c += 1) {
            out[c] += data[q + c] * weight
          }
        }
      }

      return out
    }
    const near = (data, u, v) => {
      const x = clamp(u, 0, SW - 1.001)
      const y = clamp(v, 0, SH - 1.001)
      const ix = Math.floor(x)
      const iy = Math.floor(y)
      const i = iy * SW + ix
      const fx = x - ix
      const fy = y - iy

      return (
        (data[i] * (1 - fx) + data[i + 1] * fx) * (1 - fy) +
        (data[i + SW] * (1 - fx) + data[i + SW + 1] * fx) * fy
      )
    }
    const color = [0, 0, 0]

    // Clean stage: one continuous depth field, a living floor and silk.
    for (let y = 0; y < H; y += 1) {
      for (let x = 0; x < W; x += 1) {
        let [u, v] = invert(x, y, 0.45)
        ;[u, v] = invert(x, y, depthAt(u, v))
        ;[u, v] = invert(x, y, depthAt(u, v))
        const o = (y * W + x) * 3
        const floor = smooth(716, 860, v)
        const silk = near(set.wave, u, v)
        const water = floor * (1 - silk)
        const su =
          u +
          water *
            (2.8 * Math.sin(v * 0.42 + TAU * 2 * p) +
              2 * Math.sin(v * 0.19 - TAU * p + u * 0.01))
        const sv =
          v +
          silk *
            (7 * Math.sin(u * 0.0135 - TAU * p) +
              2.4 * Math.sin(u * 0.031 - TAU * 2 * p + 1)) *
            (0.35 + 0.65 * smooth(0, 160, u)) *
            (1 - smooth(940, 1030, u))
        sample(set.plate, 3, su, sv, color)
        let level = house

        if (v > 690) {
          // The gold on the floor is the star's own light.
          const gold = near(set.gold, su, sv)
          const mine = smooth(760, 1000, u) * gold * smooth(700, 730, v)
          const glitter =
            1 +
            0.42 * water * gold * Math.sin(v * 0.31 - TAU * 3 * p + u * 0.045)
          level = mix(house, 0.2 + 0.86 * starLight, mine * 0.92) * glitter
        }

        const shine = near(set.sheen, su, sv)

        if (shine > 0.01) {
          const s = su - (-260 + smooth(0.5, 0.98, p) * 1700)
          level *= 1 + shine * 1.15 * Math.exp(-((s / 95) ** 2))
        }

        image[o] = Math.max(0, color[0]) * level
        image[o + 1] = Math.max(0, color[1]) * level
        image[o + 2] = Math.max(0, color[2]) * level
      }
    }

    // Arch bulbs keep chasing while the house is down.
    set.archBulbs.forEach((bulb, index) => {
      const [x, y] = project(bulb.x, bulb.y, depthAt(bulb.x, bulb.y))
      const wave =
        0.6 * Math.sin(TAU * (3 * p - index * 0.21)) +
        0.4 * Math.sin(TAU * (2 + ((index * 7) % 3)) * p + index * 2.4)
      const back = 1 / house - 1

      stamp(image, x, y, 52, (d2, o) => {
        const core = Math.exp(-d2 / 210)
        const halo = Math.exp(-d2 / 760)
        const gain = 1 + back * 0.75 * core + wave * (0.36 * core + 0.22 * halo)
        const glow = (0.5 + 0.5 * wave) * halo * 0.13
        image[o] = image[o] * gain + glow
        image[o + 1] = image[o + 1] * gain + glow * 0.6
        image[o + 2] = image[o + 2] * gain + glow * 0.2
      })
    })

    /** Draws one cut-out; `where` maps a picture point into the frame. */
    const draw = (alpha, box, depth, where, shade) => {
      const corners = [
        project(box[0], box[1], depth),
        project(box[2], box[3], depth),
      ]
      const pad = 34

      for (
        let y = Math.max(0, Math.floor(corners[0][1] - pad));
        y < Math.min(H, corners[1][1] + pad);
        y += 1
      ) {
        for (
          let x = Math.max(0, Math.floor(corners[0][0] - pad));
          x < Math.min(W, corners[1][0] + pad);
          x += 1
        ) {
          const [u, v] = where(x, y)
          const cover = near(alpha, u, v)

          if (
            cover < 0.004 ||
            u < box[0] - 1 ||
            u > box[2] + 1 ||
            v < box[1] - 1 ||
            v > box[3] + 1
          ) {
            continue
          }

          sample(set.image, 3, u, v, color)
          const o = (y * W + x) * 3
          const light = shade(u, v)

          for (let c = 0; c < 3; c += 1) {
            image[o + c] = mix(
              image[o + c],
              Math.max(0, color[c]) * (light[c] ?? light),
              cover,
            )
          }
        }
      }
    }

    for (const hanger of set.hanging) {
      const [hx, hy] = hanger.pivot
      const angle =
        ((hanger.swing * 1.7 * Math.PI) / 180) *
        Math.sin(TAU * (p + hanger.phase))
      const twist = 0.42 * Math.sin(TAU * (p + hanger.phase) + 1.1)
      const cos = Math.cos(angle)
      const sin = Math.sin(angle)
      const depth = depthAt(hx, hy)
      const glint = Math.exp(
        -(((Math.sin(TAU * (p + hanger.phase) + 1.1) - 0.4) / 0.16) ** 2),
      )
      draw(
        hanger.alpha,
        hanger.box,
        depth,
        (x, y) => {
          const [u, v] = invert(x, y, depth)
          const dx = u - hx
          const dy = v - hy

          return [
            hx + (dx * cos + dy * sin) / Math.cos(twist),
            hy + dy * cos - dx * sin,
          ]
        },
        () => (0.22 + 0.78 * house) * (1 + 0.55 * glint),
      )
    }

    const beams = [
      {
        from: fixtures.main,
        to: aim,
        spread: 0.15,
        color: [1, 0.76, 0.42],
        light: 0.24 * beamOn,
      },
      {
        from: fixtures.left,
        to: [520 + 230 * Math.sin(TAU * p + 0.6), 760],
        spread: 0.1,
        color: [0.12, 0.33, 1],
        light: 0.15,
      },
      {
        from: fixtures.middle,
        to: [860 - 280 * Math.sin(TAU * p), 780],
        spread: 0.1,
        color: [0.12, 0.33, 1],
        light: 0.16,
      },
    ].map((beam) => ({
      ...beam,
      from: project(...beam.from, 0.42),
      to: project(...beam.to, 0.5),
    }))
    const shine = (list, amount) => {
      for (const beam of list) {
        const lx = beam.to[0] - beam.from[0]
        const ly = beam.to[1] - beam.from[1]
        const length = Math.hypot(lx, ly)
        const ux = lx / length
        const uy = ly / length

        for (let y = 0; y < H; y += 1) {
          for (let x = 0; x < W; x += 1) {
            const px = x - beam.from[0]
            const py = y - beam.from[1]
            const along = px * ux + py * uy

            if (along < 0) {
              continue
            }

            const across = (px * uy - py * ux) / (9 + along * beam.spread)

            if (across > 1.7 || across < -1.7) {
              continue
            }

            const rays =
              1 +
              0.12 * Math.sin(across * 8 + TAU * p) +
              0.08 * Math.sin(across * 21 - TAU * 2 * p)
            const light =
              amount *
              beam.light *
              rays *
              Math.exp(-(Math.abs(across) ** 2.4) * 1.5) *
              (1 - 0.66 * clamp(along / length)) *
              (1 - smooth(length * 0.86, length * 1.12, along))
            const o = (y * W + x) * 3
            image[o] += beam.color[0] * light
            image[o + 1] += beam.color[1] * light
            image[o + 2] += beam.color[2] * light
          }
        }
      }
    }
    shine(beams, 0.85)

    // The spotlight's pool travels over the floor and the round stage.
    const pool = project(aim[0], mix(790, 742, travel), 0.6)
    stamp(image, pool[0], pool[1], 460, (_d2, o, dx, dy) => {
      const d = (dx / 250) ** 2 + (dy / 40) ** 2

      if (d < 5) {
        const light = beamOn * Math.exp(-d * 1.5)
        image[o] = image[o] * (1 + light * 1.1) + light * 0.055
        image[o + 1] = image[o + 1] * (1 + light * 1.1) + light * 0.043
        image[o + 2] = image[o + 2] * (1 + light * 1.1) + light * 0.028
      }
    })

    const spark = (front) => {
      const start = 0.49
      const speed = 0.3

      for (const item of sparks) {
        const age = (p - start - item.u * speed) / item.life

        if (age <= 0 || age >= 1) {
          continue
        }

        const at = helix(item.u, item.lane)

        if (at.front !== front) {
          continue
        }

        const ease = 1 - (1 - age) ** 2
        const [x, y] = project(
          at.x + item.off * (0.35 + ease),
          at.y + item.up * (0.35 + ease) + item.fall * age * age,
          front ? 0.74 : 0.5,
        )
        const light =
          item.light *
          Math.min(1, age * 9) *
          (1 - age) ** 1.4 *
          (0.55 + 0.45 * Math.sin(item.beat * age * TAU + item.phase))
        glow(image, x, y, item.size, light)
      }

      for (const lane of [1, -1]) {
        const u = (p - start) / speed

        if (u > 0 && u < 1.04) {
          const at = helix(Math.min(1, u), lane)

          if (at.front === front) {
            const [x, y] = project(at.x, at.y, front ? 0.74 : 0.5)
            glow(
              image,
              x,
              y,
              4.2,
              1.9 * Math.min(1, u * 8) * (1 - smooth(0.96, 1.04, u)),
            )
          }
        }
      }
    }
    spark(false)

    // The star: the face slides ahead of its side walls as the camera moves.
    const front = 0.66
    const back = 0.5
    const wallAt = (u, v) => near(set.wall, u, v)
    const key = landed * beamOn
    draw(
      set.star,
      [996, 62, 1664, 746],
      0.6,
      (x, y) => {
        let at = invert(x, y, front)
        at = invert(x, y, mix(front, back, wallAt(...at)))

        return invert(x, y, mix(front, back, wallAt(...at)))
      },
      (u, v) => {
        let sum = 0.05 * starLight
        let total = 0.05

        for (let i = 0; i < levels.length; i += 1) {
          const bulb = set.starBulbs[i]
          const d2 = (u - bulb.x) ** 2 + (v - bulb.y) ** 2

          if (d2 < 6400) {
            const weight = Math.exp(-d2 / 420)
            sum += weight * levels[i]
            total += weight
          }
        }

        const lit = sum / total
        const spot =
          0.24 *
          key *
          Math.exp(-(((u - aim[0]) / 330) ** 2)) *
          (1 - 0.35 * Math.min(1, lit))
        const base = 0.13 + 0.1 * house + spot

        return [
          base + lit * 0.78,
          base * 0.86 + lit * 0.78,
          base * 0.68 + lit * 0.78,
        ]
      },
    )
    set.starBulbs.forEach((bulb, i) => {
      const [x, y] = project(bulb.x, bulb.y, front)
      const extra = 0.05 * levels[i] + 0.42 * Math.max(0, levels[i] - 1)
      stamp(image, x, y, 60, (d2, o) => {
        const value = extra * Math.exp(-d2 / 640)
        image[o] += value
        image[o + 1] += value * 0.62
        image[o + 2] += value * 0.2
      })
    })

    // One glint runs the polished edge and flares at the points.
    const run = (p - 0.62) / 0.3

    if (run > 0 && run < 1) {
      const strength = Math.sin(Math.PI * run) ** 0.6

      for (const lead of [0, 0.5]) {
        const head = (run * 0.62 + lead) * perimeter.length

        for (let step = 0; step < 62; step += 1) {
          const index =
            Math.floor(head - step + perimeter.length) % perimeter.length
          const [x, y] = project(...perimeter[index], front)
          const value = strength * 0.34 * (1 - step / 62) ** 1.7
          stamp(image, x, y, 6, (d2, o) => {
            const add = value * Math.exp(-d2 / 4.2)
            image[o] += add
            image[o + 1] += add * 0.86
            image[o + 2] += add * 0.55
          })
        }

        const [x, y] = project(
          ...perimeter[Math.floor(head) % perimeter.length],
          front,
        )
        flareAt(image, x, y, strength * 0.75)
      }
    }

    const top =
      Math.exp(-(((p - 0.79) / 0.035) ** 2)) +
      0.5 * Math.exp(-(((p - 0.93) / 0.022) ** 2))
    const crown = project(1304.5, 76, front)
    flareAt(image, crown[0], crown[1], top * 1.25)

    for (const cluster of set.clusters) {
      const angle = TAU * (p + cluster.phase)
      const sway = (v) => {
        const high = clamp((cluster.root - v) / 300)

        return high * high * (3 - 2 * high) * 0.5 + high * 0.5
      }
      draw(
        cluster.alpha,
        cluster.box,
        0.62,
        (x, y) => {
          let [u, v] = invert(x, y, 0.6)

          for (let i = 0; i < 2; i += 1) {
            const amount = sway(v)
            ;[u, v] = invert(x, y, mix(depthAt(u, cluster.root), 0.68, amount))
            u -= amount * 14 * Math.sin(angle)
            v -= amount * 6 * Math.sin(angle * 2 + 0.8)
          }

          return [u, v]
        },
        (u) =>
          0.24 +
          0.76 * house +
          0.12 *
            Math.exp(
              -(((u - (cluster.eggs[1][0] + 40 * Math.sin(angle))) / 16) ** 2),
            ),
      )
    }

    // The same air in front of the star keeps it inside the room.
    shine(beams.slice(0, 1), 0.2)
    spark(true)

    const toward = beams[0]

    for (const mote of dust) {
      const life = (p + mote.phase) % 1
      const [x, y] = project(
        mote.x + mote.dx * (life - 0.5),
        mote.y + mote.dy * (life - 0.5),
        0.8,
      )
      const t = (y - toward.from[1]) / (toward.to[1] - toward.from[1])
      const middle = mix(toward.from[0], toward.to[0], t)
      const inside = Math.exp(-(((x - middle) / (22 + t * 130)) ** 2)) * beamOn
      const light =
        mote.light *
        Math.sin(Math.PI * life) ** 2 *
        (0.6 + 0.4 * Math.sin(TAU * (mote.beat * p + mote.phase * 5))) *
        (0.2 + 1.3 * inside)
      glow(image, x, y, mote.size, light)
    }

    for (const piece of confetti) {
      const life = (p - piece.born) / 0.27

      if (life <= 0 || life >= 1) {
        continue
      }

      const [x, y] = project(
        piece.x + piece.dx * life + 12 * Math.sin(life * 7 + piece.turn),
        piece.y + piece.dy * life,
        0.9,
      )
      const turn = piece.turn + TAU * piece.spin * life
      const facing = Math.cos(TAU * piece.flip * life + piece.turn * 3)
      const cos = Math.cos(turn)
      const sin = Math.sin(turn)
      const half = Math.max(0.7, (piece.h / 2) * Math.abs(facing))
      const alpha = smooth(0, 0.18, life) * (1 - smooth(0.7, 1, life))
      const light =
        0.34 + 0.5 * Math.abs(facing) ** 3 + 0.9 * Math.abs(facing) ** 24
      stamp(image, x, y, 14, (_d2, o, dx, dy) => {
        const a = Math.abs(dx * cos + dy * sin) - piece.w / 2
        const b = Math.abs(dy * cos - dx * sin) - half
        const cover = clamp(0.5 - a) * clamp(0.5 - b) * alpha

        if (cover > 0) {
          image[o] = mix(image[o], light * 1.05, cover)
          image[o + 1] = mix(image[o + 1], light * 0.66, cover)
          image[o + 2] = mix(image[o + 2], light * 0.17, cover)
        }
      })
    }

    return finish(image, frame)
  }
}

function glow(image, x, y, size, light) {
  if (light < 0.004) {
    return
  }

  const core = size * size
  stamp(image, x, y, Math.ceil(size * 5), (d2, o) => {
    const value =
      light * (Math.exp(-d2 / core) + 0.13 * Math.exp(-d2 / (core * 8)))
    image[o] += value
    image[o + 1] += value * 0.72
    image[o + 2] += value * 0.3
  })
}

function flareAt(image, x, y, power) {
  if (power < 0.01) {
    return
  }

  stamp(image, x, y, 90, (d2, o, dx, dy) => {
    const ray =
      Math.exp(-Math.abs(dx) / 17 - (dy * dy) / 1.8) +
      Math.exp(-Math.abs(dy) / 21 - (dx * dx) / 1.8)
    const value =
      power * (1.5 * Math.exp(-d2 / 14) + ray + 0.16 * Math.exp(-d2 / 420))
    image[o] += value
    image[o + 1] += value * 0.93
    image[o + 2] += value * 0.76
  })
}

const weights = new Float32Array(4)

function catmull(t) {
  const out = new Float32Array(weights)
  out[0] = ((-0.5 * t + 1) * t - 0.5) * t
  out[1] = (1.5 * t - 2.5) * t * t + 1
  out[2] = ((-1.5 * t + 2) * t + 0.5) * t
  out[3] = (0.5 * t - 0.5) * t * t

  return out
}

function stamp(image, cx, cy, radius, paint) {
  const top = Math.max(0, Math.floor(cy - radius))
  const low = Math.min(H - 1, Math.ceil(cy + radius))
  const left = Math.max(0, Math.floor(cx - radius))
  const right = Math.min(W - 1, Math.ceil(cx + radius))

  for (let y = top; y <= low; y += 1) {
    for (let x = left; x <= right; x += 1) {
      const dx = x - cx
      const dy = y - cy
      paint(dx * dx + dy * dy, (y * W + x) * 3, dx, dy)
    }
  }
}

/** Lens bloom, highlight shoulder, vignette and sub-level dither. */
function finish(image, frame) {
  const w = W / 4
  const h = H / 4
  const planes = [0, 1, 2].map(() => new Float32Array(w * h))

  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const o = (y * W + x) * 3
      const q = (y >> 2) * w + (x >> 2)

      for (let c = 0; c < 3; c += 1) {
        planes[c][q] += Math.min(2.5, Math.max(0, image[o + c] - 0.55)) / 16
      }
    }
  }

  const wide = planes.map((plane) => {
    boxBlur(plane, w, h, 2)
    boxBlur(plane, w, h, 2)
    const far = plane.slice()
    boxBlur(far, w, h, 9)
    boxBlur(far, w, h, 9)

    return plane.map((value, i) => value * 0.2 + far[i] * 0.4)
  })
  const out = new Uint8Array(W * H * 3)
  const noise = random(frame + 1)

  for (let y = 0; y < H; y += 1) {
    const v = clamp((y - 1.5) / 4, 0, h - 1.001)
    const iy = Math.floor(v)
    const fy = v - iy

    for (let x = 0; x < W; x += 1) {
      const u = clamp((x - 1.5) / 4, 0, w - 1.001)
      const ix = Math.floor(u)
      const fx = u - ix
      const o = (y * W + x) * 3
      const q = iy * w + ix
      const edge =
        1 -
        0.26 * smooth(0.55, 1.25, Math.hypot((x - 930) / 960, (y - 540) / 620))
      const grain = noise() - noise()

      for (let c = 0; c < 3; c += 1) {
        const glow =
          (wide[c][q] * (1 - fx) + wide[c][q + 1] * fx) * (1 - fy) +
          (wide[c][q + w] * (1 - fx) + wide[c][q + w + 1] * fx) * fy
        let value = (image[o + c] + glow) * edge
        value = value > 0.7 ? 1 - 0.3 * Math.exp((0.7 - value) / 0.3) : value
        out[o + c] = clamp(
          Math.round(
            encodeTable[Math.round(clamp(value) * 4096)] + grain * 0.6,
          ),
          0,
          255,
        )
      }
    }
  }

  return out
}
