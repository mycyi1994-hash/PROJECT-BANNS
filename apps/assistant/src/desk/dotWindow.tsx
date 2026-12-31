'use client'
import { useEffect, useRef } from 'react'
import { deskSprite } from './deskSprite'

// One logical pixel is two CSS pixels at the primary desktop scale. Draw only when
// the header changes size. Each furniture item is placed against the same sill.
function panorama(g: CanvasRenderingContext2D, w: number, titleEnd: number) {
  let state = 3127
  function rand(n: number) {
    state = (1664525 * state + 1013904223) >>> 0
    return Math.floor((state / 4294967296) * n)
  }
  const r = Math.round
  const box = (x: number, y: number, b: number, h: number, c: string) => {
    g.fillStyle = c
    g.fillRect(r(x), r(y), r(b), r(h))
  }
  const dot = (x: number, y: number, c: string) => box(x, y, 1, 1, c)
  const line = (x1: number, y1: number, x2: number, y2: number, c: string) => {
    const n = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1), 1)
    for (let i = 0; i <= n; i++) dot(x1 + (i * (x2 - x1)) / n, y1 + (i * (y2 - y1)) / n, c)
  }
  const choose = (a: string[]) => a[rand(a.length)]
  const room = '#0b151c',
    deep = '#080f1a',
    ink = '#0c1525',
    metal = '#1a3041'
  const wall = Math.min(w - 70, Math.max(titleEnd + 43, r(w * 0.334)))
  const span = w - wall,
    towers = wall + r(span * 0.627)
  const seats = Math.max(1, Math.min(5, Math.floor((span - 11) / 70)))
  const pitch = (span - 15) / seats
  const pos = (i: number) => r(wall + 9 + pitch * i)
  // Window glass and sky bands, with only a handful of dithered transition rows.
  const sky = [
    '#101f42',
    '#132953',
    '#11356a',
    '#16417f',
    '#205395',
    '#3765a4',
    '#526fac',
    '#737bb8',
    '#967cba',
    '#c180aa',
    '#ff9092',
    '#ffab7d',
    '#ffca8a',
    '#ffda91',
  ]
  box(0, 0, w, 120, room)
  box(wall, 0, span, 92, sky[0])
  for (let y = 0; y < 54; y++) {
    const idx = Math.min(13, Math.floor(y / 3.34))
    box(wall, y, span, 1, sky[idx])
    if (idx > 0 && y === Math.ceil(idx * 3.34))
      for (let x = wall + (y % 2); x < w; x += 2) if (rand(3)) dot(x, y, sky[idx - 1])
  }
  for (let i = 0; i < span / 6; i++) {
    const x = wall + rand(span),
      y = 2 + rand(24)
    dot(x, y, choose(['#6886ac', '#bed8e3', '#94b9df', '#4c6f9d']))
    if (i % 24 === 0) {
      box(x - 1, y, 3, 1, '#78a3c4')
      box(x, y - 1, 1, 3, '#8aaacb')
      dot(x, y, '#fbedd2')
    }
  }
  // Horizontal cloud banks with hard, rim-lit lower edges.
  function cloud(x: number, y: number, len: number, c: string, edge: string) {
    for (let i = 0; i < 10; i++) {
      const a = rand(len),
        b = rand(r(len * 0.43)) + 3
      const dy = (a > len * 0.3 && a < len * 0.7 ? rand(4) : rand(2)) + 1
      box(x + a, y - dy, b, dy, c)
      box(x + a + rand(4), y, b - rand(Math.min(b, 9)), 1, edge)
    }
    box(x - 7, y + 2, r(len / 4), 1, edge)
  }
  for (let i = 0; i < 5; i++) {
    cloud(wall - 26 + i * 105, 12 + rand(10), 22 + rand(36), '#245092', '#5274b1')
    cloud(wall - 5 + i * 92, 24 + rand(9), 43 + rand(14), '#605999', '#e6849a')
    cloud(wall - 29 + i * 103, 34 + rand(4), 25 + rand(29), '#a46c93', '#ffc088')
  }
  const ridge = (x: number) =>
    r(
      49 -
        Math.max(0, 17 - Math.abs(x - towers) * 0.42) +
        1.2 * Math.sin(x / 12) +
        0.6 * Math.sin(x / 4),
    )
  for (let x = wall; x < w; x++) {
    const back = r(42 + Math.sin(x / 18) * 2 + Math.sin(x / 8) * 1.2 + rand(2))
    box(x, back, 1, 61 - back, '#644d78')
    const y = ridge(x) + rand(2)
    box(x, y, 1, 66 - y, '#293e63')
    box(x, y + 4 + rand(3), 1, 15, '#213553')
    if (!rand(5)) dot(x, y + 3 + rand(5), '#cb9e85')
  }
  // Namsan tower, its observation decks and mast.
  const tx = towers,
    ty = ridge(tx)
  box(tx - 1, ty - 13, 3, 15, '#1c2b47')
  box(tx, ty - 13, 1, 14, '#99d7e2')
  box(tx, ty - 24, 1, 12, '#dcd6bb')
  for (let i = 1; i < 11; i += 3) dot(tx, ty - 24 + i, '#ff6a6a')
  dot(tx, ty - 25, '#ffb780')
  box(tx - 2, ty - 16, 5, 1, '#ffcc80')
  box(tx - 3, ty - 15, 7, 3, '#1b223a')
  box(tx - 3, ty - 14, 7, 1, '#f4efce')
  box(tx - 2, ty - 12, 5, 1, '#81e3ea')
  box(tx - 1, ty - 5, 3, 1, '#eed693')
  box(tx + 9, ty - 4, 1, 8, '#2b3550')
  dot(tx + 9, ty - 5, '#f26b70')
  // Three planes of towers, with hand-picked glass and window palettes.
  const glass = ['#6d90a7', '#7ec5d5', '#b8efea', '#f1cb8e', '#f7ad62', '#356c8d']
  function skyline(far: boolean) {
    for (let x = wall - 5; x < w;) {
      const width = far ? 3 + rand(7) : 5 + rand(10)
      const nearPeak = Math.abs(x - tx) < 49
      const y = far ? 45 + rand(12) : r(43 + rand(11)) - (nearPeak ? 0 : rand(5)) + (nearPeak ? 5 : 0)
      const base = far
        ? choose(['#344e73', '#3d5475', '#4a6285'])
        : choose(['#142b48', '#132440', '#122740', '#183453'])
      const side = far ? '#566d8b' : '#204563'
      const h = 63 - y
      box(x, y, width, h, base)
      box(x, y, 2, h, side)
      if (rand(2)) box(x + 1, y - 2, width - 3, 2, base)
      if (width > 7 && !rand(3)) {
        box(x + width - 3, y - 3, 1, 4, base)
        dot(x + width - 3, y - 4, '#ff8070')
      }
      const lit = choose(glass)
      for (let yy = y + 1; yy < 62; yy += 2) {
        if (rand(6) === 0 && width > 8) box(x + 1, yy, width - 2, 1, far ? '#7689a0' : '#31688c')
        else
          for (let j = 1; j < width - 1; j += 2)
            if (!rand(3))
              dot(
                x + j,
                yy,
                far ? choose(['#6383a0', '#a5b6bf', '#eda583']) : rand(3) ? lit : choose(glass),
              )
      }
      x += width + rand(3) - 1
    }
  }
  skyline(true)
  skyline(false)
  // Yeouido glass skyscrapers.
  function highrise(x: number, y: number, b: number, n: number) {
    box(x, y, b, 59 - y, '#112642')
    box(x, y, r(b / 3), 59 - y, '#234967')
    box(x, y, b, 1, '#82bbc6')
    box(x + 1, y - 1, b - 3, 1, '#132641')
    for (let i = 0; i < b; i += 2)
      for (let j = y + 2; j < 58; j += 2) {
        if (rand(3)) dot(x + i, j, choose(['#80bccb', '#2b5c85', '#256891', '#bcdcec', '#e1af73']))
      }
    box(x, y, 1, 57 - y, '#5e96b0')
    if (n) {
      box(x + b - 3, y - 4, 1, 4, '#14253f')
      dot(x + b - 3, y - 5, '#ff8f7a')
    }
  }
  highrise(wall + r(span * 0.15), 29, 10, 1)
  highrise(wall + r(span * 0.15) + 12, 34, 9, 0)
  highrise(wall + r(span * 0.38), 32, 12, 0)
  highrise(wall + r(span * 0.855), 30, 10, 1)
  highrise(wall + r(span * 0.89), 25, 13, 0)
  // Han River, reflected signage and bridge.
  box(wall, 59, span, 25, '#083558')
  box(wall, 59, span, 1, '#327487')
  for (let i = 0; i < span / 2; i++) {
    const x = wall + rand(span),
      h = 2 + rand(14)
    const col = choose(['#185d8f', '#509cba', '#3486b4', '#298899', '#8de9ed', '#b57b69', '#ffb365'])
    for (let dy = 0; dy < h; dy++)
      if (rand(3)) box(x + rand(3) - 1, 60 + dy, 1 + rand(3), 1, dy > 8 && rand(2) ? '#1a4460' : col)
  }
  for (let i = 0; i < span / 2; i++)
    box(wall + rand(span), 60 + rand(21), 1 + rand(7), 1, rand(3) ? '#132f52' : '#2c6081')
  const by = 64
  box(wall, by, span, 2, '#131f38')
  box(wall, by, span, 1, '#855967')
  for (let i = wall; i < w; i += 22) {
    box(i, by + 1, 2, 3, '#111e35')
    box(i - 1, by + 2, 4, 1, '#14243b')
    for (let k = 0; k < 4; k++) box(i + k * 5, by - 1, 2, 1, '#ffcb7d')
    if (rand(3) === 1) box(i + 4, by + 2, 2, rand(4), '#c47b54')
  }
  box(wall, 75, span, 15, '#14243a')
  for (let x = wall; x < w; x += 2) box(x, 71 + rand(6), 2, 7, '#142439')
  for (let x = wall; x < w; x += 5) dot(x, 76 + rand(4), choose(glass))
  // Window frames and a little light falling on their inner edges.
  const frames = Math.max(3, r(span / 57))
  for (let i = 0; i <= frames; i++) {
    let x = wall + r((span * i) / frames)
    if (Math.abs(x - tx) < 11) x += 14
    box(x - 1, 0, 4, 87, '#0b172c')
    box(x + 2, 0, 1, 86, '#294364')
    box(x - 1, 38, 1, 28, '#432f49')
    box(x, 0, 1, 85, '#0a1323')
  }
  box(wall, 0, span, 2, '#0a1423')
  box(wall, 2, span, 1, '#202338')
  for (let x = wall + 5; x < w; x += 47) box(x, 0, 27, 1, '#3e2929')
  box(wall, 83, span, 9, deep)
  box(wall, 83, span, 1, '#382e3c')
  box(wall, 91, span, 29, ink)
  // Cone lamp shades and parallel steps of amber light.
  function lamp(x: number, y: number) {
    box(x, 0, 1, y, '#151728')
    box(x - 1, y - 2, 3, 3, '#693f31')
    for (let i = 0; i < 5; i++) {
      box(x - 2 - i, y + i, 5 + i * 2, 1, '#111826')
      box(x - i, y + i, 1, 1, '#53404a')
    }
    box(x - 7, y + 5, 15, 2, deep)
    box(x - 6, y + 6, 13, 1, '#ffa642')
    box(x - 3, y + 6, 7, 1, '#fffbbe')
    box(x - 2, y + 7, 5, 1, '#ffcf69')
    for (let t = 0; t < 27; t++) {
      box(
        x - 6 - r(t * 0.4),
        y + 7 + t,
        13 + r(t * 0.4) * 2,
        1,
        t < 4 ? '#ffad4226' : t < 12 ? '#ffad4218' : '#ffad420c',
      )
      if (t < 9)
        box(x - 4 - r(t * 0.25), y + 7 + t, 9 + 2 * r(t * 0.25), 1, t < 4 ? '#ffb43658' : '#ffb43626')
    }
  }
  const lampCount = seats > 3 ? 3 : seats > 1 ? 2 : 1
  for (let i = 0; i < lampCount; i++) lamp(wall + r(span * [0.096, 0.445, 0.82][i]), 29 + (i % 2) * 5)
  function bookcase(x: number) {
    box(x - 32, 0, 34, 120, '#101926')
    box(x - 27, 0, 27, 120, '#0c1321')
    box(x, 0, 3, 120, '#192237')
    box(x + 2, 0, 1, 120, '#48313a')
    for (let y = 20; y < 120; y += 21) {
      box(x - 30, y, 32, 2, '#362633')
      box(x - 23, y, 25, 1, '#5a3b39')
      box(x - 30, y + 2, 32, 2, deep)
      for (let j = 0; j < 7; j++) {
        const height = 9 + rand(7)
        const xx = x - 4 - j * 4
        box(xx, y - height, 3, height, choose(['#162339', '#49353d', '#20384a', '#724238', '#233841']))
        box(xx, y - height, 1, height, '#080f1c68')
        box(xx, y - height + 2, 2, 1, choose(['#96614a', '#2b4856']))
      }
    }
    for (let i = 0; i < 24; i++)
      box(
        x - 32 + i,
        0,
        1,
        120,
        '#0b151c' +
          Math.max(15, 255 - i * 10)
            .toString(16)
            .padStart(2, '0'),
      )
  }
  box(0, 0, wall, 120, room)
  if (wall - titleEnd >= 38) bookcase(wall - 3)
  // Hand-built interior, including the shelves in shadow behind the team name.
  for (let x = 0; x < wall - 32; x += 4)
    for (let y = 0; y < 114; y += 4) {
      if (rand(3)) dot(x + (y % 8 ? 2 : 0), y, x < wall - 68 ? '#0e1b24' : '#14212c')
    }
  function plant(x: number, y: number, k: number) {
    box(x - 3, y - 6, 7, 6, '#833f2e')
    box(x - 4, y - 6, 9, 1, '#ef9153')
    box(x + 1, y - 5, 3, 5, '#422838')
    box(x - 2, y - 5, 1, 4, '#c8693d')
    for (let i = 0; i < k; i++) {
      const b = x + rand(k + 3) - r((k + 3) / 2),
        h = 4 + rand(k + 4)
      line(x, y - 7, b, y - 6 - h, '#153742')
      const dx = b >= x ? 1 : -1
      const c = choose(['#1a5653', '#277162', '#225055', '#35836b'])
      for (let a = 0; a < 4; a++) {
        box(b + a * dx, y - 7 - h - (a < 2 ? a : 2), 2, 3, c)
        dot(b + a * dx, y - 7 - h - (a < 2 ? a : 2), dx > 0 ? '#417563' : '#73975d')
      }
    }
  }
  for (let i = 0; i < 3; i++) plant(wall + 3 + i * 4, 85 + i * 4, 16 + rand(12))
  const y = 96
  box(wall - 3, y, span + 4, 24, deep)
  box(wall - 3, y, span + 4, 3, '#8c503d')
  box(wall - 3, y, span + 4, 1, '#ec9758')
  for (let x = wall; x < w; x += 4) box(x, y + 1, rand(4), 1, '#ab6242')
  for (let i = 0; i < seats; i++) {
    const start = pos(i),
      focus = r(start + pitch * 0.3),
      mx = focus + 11
    // Drawer and the desktop, laptop stands, task windows, and keyboard.
    box(start - 1, y + 3, 14, 21, '#141e2d')
    box(start + 12, y + 3, 1, 21, '#3c2f35')
    for (let l = 0; l < 3; l++) {
      box(start, y + 4 + l * 7, 11, 6, '#292938')
      box(start + 4, y + 5 + l * 7, 4, 1, '#584044')
    }
    box(mx + 11, y - 9, 3, 8, metal)
    box(mx + 7, y - 1, 12, 1, '#4c5861')
    box(mx - 1, y - 22, 28, 18, deep)
    box(mx, y - 22, 26, 1, '#2f3b4d')
    const col = ['#115565', '#0e4366', '#234764', '#134253', '#254959'][i]
    box(mx + 1, y - 20, 24, 14, col)
    box(mx + 1, y - 20, 24, 1, '#3a888a')
    box(mx + 1, y - 19, 5, 13, '#143d53')
    for (let l = 0; l < 4; l++) box(mx + 2, y - 18 + 2 * l, 2, 1, '#276a79')
    for (let l = 0; l < 5; l++)
      box(mx + 8, y - 18 + 2 * l, 4 + rand(10), 1, choose(['#60b8ad', '#358897', '#64a8ac', '#40878d']))
    if (i === 1 || i === 3) {
      box(mx + 6, y - 18, 18, 11, '#112d45')
      const points = [0, 2, 2, 3, 5, 3, 4, 3, 4, 5, 7, 7, 8, 6, 6, 9, 8]
      for (let k = 0; k < 17; k++) {
        const v = points[k]
        box(mx + 7 + k, y - 8 - v, 1, v + 1, '#136568')
        dot(mx + 7 + k, y - 8 - v, i === 1 ? '#8fe8b3' : '#f6cc6d')
      }
    }
    if (i === 2) {
      box(mx + 15, y - 18, 9, 7, '#153451')
      box(mx + 16, y - 17, 7, 5, '#497bbc')
      box(mx + 17, y - 14, 2, 1, '#ffdd7d')
      box(mx + 18, y - 15, 3, 2, '#f69c82')
    }
    box(mx + 22, y - 21, 3, 1, '#3a4758')
    box(mx + 12, y - 5, 2, 1, '#47636b')
    box(mx + 6, y - 1, 8, 1, '#57888b')
    box(focus + 8, y - 1, 9, 1, '#3c4654')
    // Coffee, notebooks, and leafy dividers.
    if (i % 2 === 0) {
      box(mx + 30, y - 5, 5, 5, '#ae6650')
      box(mx + 30, y - 5, 5, 1, '#ffe398')
      box(mx + 30, y - 4, 2, 4, '#ffb367')
      box(mx + 35, y - 4, 2, 3, '#d28560')
      dot(mx + 35, y - 3, '#142138')
    } else plant(mx + 34, y, 6)
    box(focus - 21, y - 2, 10, 2, '#715448')
    box(focus - 21, y - 3, 9, 1, '#c78e57')
    deskSprite(g, focus, y, i)
    box(focus - 13, y - 3, 24, 19, '#080f1a')
    box(focus - 11, y - 5, 20, 21, '#0c1322')
    box(focus - 10, y - 5, 18, 1, '#452e36')
    box(focus - 12, y - 3, 1, 11, '#302737')
    box(focus - 10, y - 3, 18, 13, '#172339')
    for (let yy = y - 3; yy < y + 10; yy++)
      for (let xx = focus - 10; xx < focus + 8; xx += 2) dot(xx + (yy % 2), yy, '#10192a')
    box(focus + 10, y - 1, 1, 11, '#274455')
    box(focus - 3, y + 16, 4, 9, '#111c2c')
    box(focus - 15, y + 5, 2, 8, '#141c2b')
  }
  plant(w - 4, y, 18)
  // Two rows of stepped shadows join the edge of the scene to the workspace.
  for (let j = 0; j < 14; j++)
    for (let x = wall - 35; x < w; x++) {
      if (((x % 4) * 5 + (j % 4) * 3) % 16 < j - 1) dot(x, 106 + j, room)
    }
  box(0, 118, w, 2, room)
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
