'use client'
import { useEffect, useRef } from 'react'
// One scene on a 120-row pixel grid. The text sets its own safe area. All
// architecture is placed relative to the usable skyline, including on phones.
function panorama(g: CanvasRenderingContext2D, w: number, titleEnd: number) {
  const gold = true
  let seed = gold ? 6081 : 3775
  const random = (n: number) => {
    seed = (1664525 * seed + 1013904223) >>> 0
    return Math.floor((n * seed) / 4294967296)
  }
  const r = Math.round
  function rect(x: number, y: number, width: number, height: number, color: string) {
    g.fillStyle = color
    g.fillRect(r(x), r(y), r(width), r(height))
  }
  function line(x: number, y: number, a: number, b: number, c: string) {
    const n = Math.max(1, Math.abs(a - x), Math.abs(b - y))
    for (let i = 0; i <= n; i++) rect(x + ((a - x) * i) / n, y + ((b - y) * i) / n, 1, 1, c)
  }
  const bg = '#101e27'
  rect(0, 0, w, 120, bg)
  const edge = Math.min(w - 54, Math.max(titleEnd + 9, r(w * 0.22)))
  g.save()
  g.beginPath()
  g.rect(edge, 0, w - edge, 120)
  g.clip()
  const span = w - edge
  const narrow = span < 235
  const tower = r(edge + span * (narrow ? 0.58 : gold ? 0.49 : 0.61))
  const sky = gold
    ? ['#18243d', '#262e4e', '#42446a', '#645574', '#9d6c79', '#d88973', '#f6ac72', '#ffd195', '#ffe1a6']
    : ['#0e203a', '#132c49', '#173b5b', '#1d4b69', '#2f627b', '#497e91', '#779dac', '#d0adb1', '#f0b29a']
  // Broken bands of light over Namsan. Avoid smoothing the edges of the clouds.
  for (let y = 0; y < 77; y++) {
    const k = Math.min(8, Math.floor(y / 8))
    rect(edge, y, span, 1, sky[k])
    if (y % 8 <= 1 && k) for (let x = edge + (y % 2); x < w; x += 2) rect(x, y, 1, 1, sky[k - 1])
  }
  for (let i = 0; i < span / 3; i++) {
    const x = edge + random(span),
      y = random(50) + 4
    if (i % 2) rect(x, y, 1, 1, random(6) ? '#bccce185' : '#eed8c5')
    else {
      const len = 4 + random(38)
      rect(x, y, len, 1, '#ffe0d229')
      rect(x + len / 4, y - 1, len * 0.5, 1, '#969aba30')
      if (y >= 31) rect(x - 7, y + 2, len * 0.42, 1, '#ffe3c640')
    }
  }
  const cx = r(edge + span * (narrow ? 0.84 : gold ? 0.73 : 0.36)),
    cy = gold ? 43 : 23
  for (let y = -8; y <= 8; y++) {
    const dx = r(Math.sqrt(64 - y * y))
    const right = gold ? dx : y >= -6 ? -6 - Math.round(Math.sqrt(64 - (y - 2) * (y - 2))) : dx
    if (gold || right >= -dx) rect(cx - dx, cy + y, 2 * dx + 1, 1, gold ? '#ffe1a1' : '#d8eae5')
    else if (dx > 0)
      rect(
        cx + Math.max(-dx, -4 + r(Math.sqrt(64 - (y - 2) * (y - 2)))),
        cy + y,
        Math.max(0, dx + 1 - Math.max(-dx, -4 + r(Math.sqrt(64 - (y - 2) * (y - 2))))),
        1,
        '#daece6',
      )
  }
  if (gold) {
    rect(cx - 15, cy + 4, 21, 1, '#db946b')
    rect(cx - 4, cy + 6, 20, 1, '#e4a375')
  }
  for (let layer = 0; layer < 3; layer++) {
    const c = (gold ? ['#b37472', '#805a6c', '#49415d'] : ['#4d758a', '#375e77', '#234461'])[layer]
    for (let x = edge; x < w; x++) {
      const q = x + (gold ? 81 : 0)
      const f = 63 + layer * 7 + Math.sin(q / 22 + layer * 2) * 4 + Math.sin(q / 6 + layer) * 1.5
      const peak = 48 + layer * 2 + Math.abs(x - tower) * 0.34 + Math.sin(x / 4) * 0.6
      const y = Math.min(f, peak) + random(2)
      rect(x, y, 1, 87 - y, c)
    }
  }
  // Seoul tower, warm observation decks and mast.
  const iron = gold ? '#363044' : '#10293e',
    lit = gold ? '#ffe091' : '#fbb784'
  rect(tower - 2, 29, 5, 25, iron)
  rect(tower - 1, 30, 1, 18, lit)
  rect(tower, 10, 1, 20, iron)
  for (let i = 0; i < 4; i++) rect(tower, 10 + i * 3, 1, 1, i % 2 ? '#fee295' : '#ff856f')
  rect(tower - 2, 19, 5, 2, iron)
  rect(tower - 4, 23, 9, 7, iron)
  rect(tower - 5, 24, 11, 2, iron)
  for (let j = -4; j <= 4; j += 2) rect(tower + j, 25, 1, 1, lit)
  rect(tower - 3, 28, 7, 1, lit)
  const wall = gold ? ['#50405b', '#332e49', '#1c2136'] : ['#274564', '#1d344e', '#112438']
  const lights = gold
    ? ['#d79263', '#edb06c', '#ffd899', '#a9929b', '#7c708a']
    : ['#8cccd2', '#6399ad', '#407698', '#edac79', '#f8d7a0']
  for (let layer = 0; layer < 3; layer++) {
    let x = edge + random(5)
    while (x < w) {
      const b = 3 + random(7) + layer * 3
      const h = 3 + random(14) + (Math.abs(x - tower) > 38 && random(8) === 0 ? random(19) : 0)
      const y = 82 - h - layer
      rect(x, y, b, h + 3, wall[layer])
      rect(x, y, 1, h, layer === 2 ? '#344257' : '#7097b45f')
      if (h >= 16) {
        rect(x + 2, y - 2, b - 3, 2, wall[layer])
        rect(x + 2, y - 2, b - 4, 1, lit)
        rect(x + b - 3, y - 5, 1, 3, wall[layer])
        rect(x + b - 3, y - 5, 1, 1, '#fa8066')
      }
      for (let v = y + 2; v < 81; v += 3)
        for (let z = x + 1; z < x + b - 1; z += 3)
          if (random(4) < 2) rect(z, v, random(2) + 1, 1, lights[random(5)])
      x += b + random(3)
    }
  }
  rect(edge, 82, span, 38, gold ? '#393450' : '#102d45')
  for (let x = edge; x < w; x++) {
    if (!random(4)) rect(x, 82, 2, 1, lit)
    const c = lights[random(5)]
    const length = 4 + random(23)
    for (let i = 0; i < length; i += 2)
      if (!random(4))
        rect(x + random(5) - 2, 83 + i + random(2), 1 + random(5), 1, c + (i > 11 ? '44' : 'ad'))
  }
  for (let i = 0; i < span / 2; i++)
    rect(edge + random(span), 86 + random(34), random(22) + 1, 1, '#06152677')
  if (!narrow) {
    // Suspension bridge and traffic. Break each diagonal at integer coordinates.
    const ax = r(edge + span * 0.75)
    const post = gold ? '#281f37' : '#092137'
    for (const x of [ax, ax + 66]) {
      rect(x - 1, 64, 3, 40, post)
      rect(x, 64, 1, 33, lit)
      rect(x - 3, 94, 7, 10, post)
      rect(x, 60, 1, 4, post)
      rect(x, 60, 1, 1, '#ff8965')
      for (let i = -28; i <= 28; i += 4) {
        line(x, 67, x + i, 92, i % 8 ? post : lit)
      }
    }
    rect(ax - 96, 93, w, 4, post)
    rect(ax - 96, 92, w, 1, '#d38868')
    for (let x = ax - 96; x < w; x += 19) rect(x, 97, 3, 5, post)
    for (let x = ax - 96; x < w; x += 4) rect(x, 92, 1 + random(2), 1, random(3) ? '#ffeac4' : '#fc7362')
  }
  for (let x = edge; x < w; x++) {
    const a = (x - edge) / span
    const y = 115 - Math.sin(x / 17) * 2 - Math.max(0, 0.43 - a) ** 2 * 245 - random(4)
    rect(x, y, 1, 120 - y, '#0b1928')
    if (!random(3)) rect(x, y - 3, 1, 4, '#0b1928')
  }
  // Darken by whole pixels where the skyline meets the typeset team name.
  const blend = span * (narrow ? 0.35 : 0.32)
  for (let i = 0; i < blend; i++) {
    const opacity = (1 - i / blend) ** 1.4
    rect(
      edge + i,
      0,
      1,
      120,
      bg +
        Math.round(255 * opacity)
          .toString(16)
          .padStart(2, '0'),
    )
    if (i % 2 === 0) for (let y = 0; y < 120; y += 3) rect(edge + i, y, 1, 1, bg + '40')
  }
  g.restore()
}
export function DotWindow() {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const el = canvas.current
    if (!el) return
    let prev = ''
    const sign = el.parentElement?.querySelector('.oh-sign')
    if (!sign) return
    const draw = () => {
      const w = Math.max(220, Math.round((120 * el.clientWidth) / Math.max(1, el.clientHeight)))
      const titleEnd = Math.round(
        ((sign.getBoundingClientRect().right - el.getBoundingClientRect().left) * w) /
          Math.max(1, el.clientWidth),
      )
      const id = w + '-' + titleEnd
      if (id === prev || el.clientHeight === 0) return
      prev = id
      el.width = w
      const g = el.getContext('2d', { alpha: false })
      if (g) panorama(g, w, titleEnd)
    }
    draw()
    const observer = new ResizeObserver(draw)
    observer.observe(el)
    observer.observe(sign)
    return () => observer.disconnect()
  }, [])
  return <canvas ref={canvas} className="oh-wall" width="580" height="120" aria-hidden="true" />
}
