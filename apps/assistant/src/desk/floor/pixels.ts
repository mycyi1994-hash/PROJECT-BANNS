// Fixed pixel grid, with local coordinates for each workstation. No network assets or
// market feeds here. Monitor content is decorative and never shows executable prices.
export type Occupant = {
  id: string
  seat: number
  name: string
  role: string
  face: number
  hair: number
  color: string
  busy?: boolean
}
export const WIDTH = 960,
  HEIGHT = 536
export function layout(team: Occupant[]) {
  const sorted = [...team].sort((a, b) => a.seat - b.seat)
  const back = team.length <= 3 ? 0 : Math.ceil(team.length / 2)
  return sorted.map((person, i) => {
    const far = i < back,
      count = far ? back : team.length - back
    const column = far ? i : i - back
    // Keep the first employee near the middle even as new people are hired.
    const slots = [[0], [0, 1], [1, 0, 2], [1, 2, 0, 3], [2, 1, 3, 0, 4]][count - 1]
    const step = Math.min(940 / count, count === 2 ? 343 : 288)
    const slot = slots[column]
    const shift = count === 1 ? 0 : count === 5 ? (far ? -5 : 5) : far ? -17 : 19
    const x = Math.round(480 + shift + (slot - (count - 1) / 2) * step)
    // Leave clearance below the far row for labels even when desks line up.
    const y = !back ? 383 + (slot % 2) * 18 : far ? 278 + (slot % 2) * 14 : 482 - (slot % 2) * 17
    const width = !back ? 224 : count === 5 ? (far ? 157 : 173) : far ? 180 : 188
    return { person, x, y, width, flip: count >= 4 ? slot % 2 === 1 || slot === count - 1 : x > 510 }
  })
}

type Coord = [number, number]
type Context = CanvasRenderingContext2D
const ink = '#101622'
function pen(c: Context) {
  function r(x: number, y: number, w: number, h: number, color: string) {
    c.fillStyle = color
    c.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h))
  }
  function line(x: number, y: number, X: number, Y: number, color: string, t = 1) {
    const d = Math.max(1, Math.abs(X - x), Math.abs(Y - y))
    for (let i = 0; i <= d; i++) r(x + ((X - x) * i) / d, y + ((Y - y) * i) / d, t, t, color)
  }
  function shape(points: Coord[], color: string) {
    const ys = points.map((p) => p[1])
    for (let y = Math.min(...ys); y < Math.max(...ys); y++) {
      const xs: number[] = []
      points.forEach(([u, v], i) => {
        const [a, b] = points[(i + 1) % points.length]
        if ((y >= v && y < b) || (y >= b && y < v))
          xs.push(Math.round(u + ((a - u) * (y - v)) / (b - v)))
      })
      xs.sort((a, b) => a - b)
      for (let i = 1; i < xs.length; i += 2) r(xs[i - 1], y, xs[i] - xs[i - 1] + 1, 1, color)
    }
  }
  function ellipse(x: number, y: number, a: number, b: number, color: string) {
    for (let v = -b; v <= b; v++) {
      const half = Math.round(a * Math.sqrt(1 - (v / b) ** 2))
      r(x - half, y + v, half * 2 + 1, 1, color)
    }
  }
  function halo(x: number, y: number, size: number, light: string) {
    const g = c.createRadialGradient(x, y, 0, x, y, size)
    g.addColorStop(0, light)
    g.addColorStop(1, light.slice(0, 7) + '00')
    c.fillStyle = g
    c.fillRect(x - size, y - size, 2 * size, 2 * size)
  }
  return { r, line, shape, ellipse, halo }
}
type Pen = ReturnType<typeof pen>

function chair({ r, ellipse, line, shape }: Pen) {
  ellipse(49, 107, 29, 5, '#060b1488')
  r(41, 78, 6, 24, ink)
  r(42, 83, 2, 14, '#596071')
  for (const [x, y] of [
    [26, 104],
    [41, 108],
    [65, 106],
    [59, 102],
  ]) {
    line(44, 98, x, y - 2, '#111724', 3)
    line(44, 98, x, y - 2, '#4d5361')
    r(x - 1, y, 5, 4, '#111521')
  }
  shape(
    [
      [14, 35],
      [36, 35],
      [43, 68],
      [62, 72],
      [62, 80],
      [32, 80],
      [23, 75],
    ],
    ink,
  )
  shape(
    [
      [16, 36],
      [34, 36],
      [42, 69],
      [26, 69],
    ],
    '#323e4c',
  )
  for (let y = 40; y < 65; y += 3) r(18 + (y - 40) * 0.29, y, 13, 1, '#1a2634')
  line(16, 35, 34, 35, '#8b7a70')
  line(15, 36, 23, 66, '#746d69', 2)
  line(19, 42, 27, 70, '#15202d', 3)
  r(28, 73, 33, 5, '#232d3c')
  r(28, 73, 28, 1, '#66707b')
  r(29, 61, 4, 15, ink)
  r(25, 60, 17, 3, '#131925')
  r(25, 60, 16, 1, '#69666b')
}
function colleague(p: Pen, member: Pick<Occupant, 'hair' | 'color' | 'face'>, tick: number) {
  const { r, line, shape, ellipse, halo } = p
  const style = member.hair,
    face = member.face,
    accent = member.color
  const blink = (tick + face * 13) % 32 === 7
  const coat =
    [
      '#435869',
      '#4a525e',
      '#857367',
      '#42536b',
      '#7a5648',
      '#364958',
      '#584353',
      '#374655',
      '#454b58',
      '#615964',
    ][face] || '#3f4853'
  // Match the four portrait complexions under the warm desk light.
  const tone = [0, 0, 0, 1, 0, 1, 2, 0, 3, 1][face] ?? 0
  const skin = ['#f4bc91', '#df905c', '#c76a3d', '#a65035'][tone]
  const shadow = ['#bb795b', '#a85538', '#80352e', '#56242a'][tone]
  const hair =
    [
      '#372630',
      '#1a1a22',
      '#67362b',
      '#202335',
      '#4b2b25',
      '#24191f',
      '#252334',
      '#432936',
      '#29242b',
      '#422a2c',
    ][face] || '#342530'
  const shine =
    [
      '#865043',
      '#514049',
      '#ab6140',
      '#51465a',
      '#91603e',
      '#604032',
      '#5c4240',
      '#905749',
      '#574040',
      '#79534a',
    ][face] || '#785040'
  // Trousers, shoes and the chambray or jacket silhouette.
  shape(
    [
      [41, 65],
      [75, 68],
      [84, 74],
      [89, 99],
      [77, 100],
      [68, 82],
      [48, 79],
      [37, 74],
    ],
    '#151c2c',
  )
  line(63, 79, 74, 81, '#3b4251', 2)
  line(74, 81, 80, 100, '#2f3747', 3)
  r(77, 99, 17, 5, ink)
  r(79, 99, 10, 2, '#50423f')
  r(78, 104, 16, 1, '#5a4b46')
  shape(
    [
      [47, 36],
      [62, 36],
      [72, 47],
      [69, 67],
      [44, 71],
      [36, 63],
      [39, 46],
    ],
    ink,
  )
  shape(
    [
      [48, 37],
      [61, 37],
      [70, 47],
      [67, 65],
      [44, 69],
      [38, 62],
      [40, 46],
    ],
    coat,
  )
  shape(
    [
      [40, 46],
      [48, 43],
      [45, 63],
      [55, 66],
      [42, 67],
      [38, 60],
    ],
    '#101b2980',
  )
  shape(
    [
      [49, 38],
      [56, 39],
      [64, 44],
      [67, 57],
      [55, 45],
    ],
    '#e5dfcd',
  )
  shape(
    [
      [49, 38],
      [58, 38],
      [59, 42],
      [50, 41],
    ],
    shadow,
  )
  line(41, 45, 45, 40, '#cc9770', 2)
  line(43, 45, 55, 47, accent)
  r(53, 50, 2, 5, accent)
  // Backlit hair and face. The profile portrait controls natural tone and eyewear.
  if (style === 0 || style === 2 || style === 4) {
    ellipse(42, 34, 9, 13, hair)
    ellipse(41, 44, 9, 6, hair)
    line(34, 31, 32, 41, shine, 2)
    line(36, 43, 39, 49, shine)
  }
  if (style === 4) {
    ellipse(36, 15, 8, 8, hair)
    line(30, 12, 35, 7, shine, 2)
  }
  ellipse(53, 23, 16, 17, ink)
  ellipse(53, 23, 15, 17, hair)
  shape(
    [
      [51, 15],
      [66, 15],
      [68, 19],
      [68, 26],
      [71, 29],
      [68, 30],
      [67, 35],
      [64, 38],
      [57, 38],
      [49, 32],
      [48, 25],
    ],
    shadow,
  )
  shape(
    [
      [54, 16],
      [65, 16],
      [67, 20],
      [67, 26],
      [70, 29],
      [67, 30],
      [66, 35],
      [64, 37],
      [58, 36],
      [53, 31],
      [51, 22],
    ],
    skin,
  )
  r(66, 22, 1, 5, '#ffe0ad')
  r(65, 32, 2, 1, '#925343')
  r(60, 30, 4, 2, '#e19c77')
  r(60, 22, 5, 1, '#5c3932')
  r(62, 25, 2, blink ? 1 : 3, '#252131')
  if (!blink) r(63, 25, 1, 1, '#c3dde6')
  ellipse(50, 28, 3, 4, skin)
  r(49, 27, 2, 3, shadow)
  if (style === 1 || style === 5 || face === 4) {
    line(51, 25, 68, 24, '#282738')
    r(59, 25, 1, 4, '#363344')
    r(60, 29, 6, 1, '#393443')
    r(66, 24, 1, 5, '#332d3a')
    r(60, 25, 5, 1, '#e1f8ff99')
  }
  const fringe: Coord[][] = [
    [
      [38, 21],
      [44, 10],
      [59, 8],
      [67, 13],
      [69, 22],
      [64, 19],
      [59, 15],
      [53, 24],
      [49, 24],
      [46, 35],
      [40, 39],
    ],
    [
      [38, 24],
      [35, 18],
      [38, 15],
      [38, 10],
      [46, 9],
      [49, 5],
      [61, 7],
      [66, 11],
      [70, 12],
      [68, 20],
      [65, 17],
      [64, 21],
      [58, 17],
      [53, 23],
      [49, 23],
      [45, 32],
    ],
    [
      [36, 30],
      [36, 18],
      [44, 8],
      [58, 6],
      [66, 12],
      [69, 21],
      [60, 20],
      [57, 17],
      [56, 21],
      [52, 22],
      [50, 34],
      [45, 41],
      [37, 37],
    ],
    [
      [38, 25],
      [38, 13],
      [44, 10],
      [50, 7],
      [62, 6],
      [68, 9],
      [71, 15],
      [68, 20],
      [63, 18],
      [57, 16],
      [51, 20],
      [47, 30],
    ],
    [
      [38, 24],
      [43, 10],
      [57, 7],
      [66, 11],
      [69, 18],
      [64, 17],
      [57, 14],
      [51, 22],
      [46, 25],
      [44, 34],
    ],
    [
      [37, 24],
      [36, 16],
      [40, 12],
      [43, 8],
      [49, 7],
      [58, 7],
      [65, 11],
      [68, 17],
      [59, 16],
      [54, 20],
      [48, 21],
      [45, 32],
    ],
  ]
  shape(fringe[style] || fringe[0], hair)
  if (face === 3 && style === 3) {
    for (const [x, y] of [
      [42, 14],
      [48, 10],
      [54, 9],
      [60, 10],
      [66, 13],
    ]) {
      ellipse(x, y, 5, 5, hair)
      r(x - 2, y - 4, 4, 2, shine)
    }
  }
  line(39, 15, 45, 9, shine, 2)
  line(46, 9, 55, 7, shine, 2)
  line(38, 16, 37, 23, shine)
  line(45, 16, 53, 11, shine)
  r(41, 17, 3, 2, shine)
  if (style === 0 || style === 2) line(47, 32, 44, 42, shine, 2)
  if (style === 5) {
    line(39, 21, 44, 12, '#6f6972', 3)
    ellipse(46, 26, 5, 7, '#141b28')
    ellipse(47, 26, 3, 5, accent)
  }
  halo(72, 29, 23, '#a2e8ff24')
}
function plant({ r, line, ellipse }: Pen, x: number, y: number) {
  ellipse(x, y + 1, 10, 2, '#21141c77')
  for (const [dx, dy] of [
    [-7, -19],
    [7, -21],
    [0, -25],
    [-10, -14],
    [9, -15],
    [-4, -23],
  ]) {
    line(x, y - 5, x + dx, y + dy, '#364d3b')
    ellipse(x + dx, y + dy, 3, 4, dx < 0 ? '#397853' : '#20513c')
    line(x + dx - 1, y + dy - 3, x + dx + 2, y + dy - 1, dx < 0 ? '#a5bd65' : '#62905a')
  }
  r(x - 6, y - 10, 12, 10, '#aa7852')
  r(x - 4, y - 9, 7, 9, '#dfbb88')
  r(x - 7, y - 11, 14, 2, '#fae2b1')
}
function table(p: Pen, member: Occupant, tick: number, market: boolean) {
  const { r, shape, ellipse, line, halo } = p
  const dark = market || member.seat % 3 === 2
  const brass = dark ? '#b2a486' : '#dfad7f',
    wood = dark ? '#474755' : '#80503c'
  const phase = tick + member.face * 7,
    active = member.busy
  // Steel feet, storage pedestal and a bevelled walnut top.
  for (const x of [44, 97, 148]) {
    r(x, 70, 5, 37, ink)
    r(x + 1, 78, 1, 28, '#71646a')
    r(x - 3, 106, 11, 2, ink)
  }
  r(113, 73, 33, 32, ink)
  r(116, 77, 27, 26, '#393138')
  for (let i = 0; i < 3; i++) {
    r(117, 78 + i * 8, 25, 7, '#654333')
    r(117, 78 + i * 8, 25, 1, '#ac7152')
    r(126, 80 + i * 8, 7, 1, '#2d2020')
  }
  shape(
    [
      [43, 56],
      [145, 56],
      [158, 69],
      [158, 77],
      [38, 77],
      [37, 69],
    ],
    ink,
  )
  shape(
    [
      [44, 56],
      [144, 56],
      [157, 69],
      [38, 69],
    ],
    dark ? '#726961' : '#b78465',
  )
  r(39, 69, 118, 6, wood)
  r(39, 70, 118, 2, dark ? '#383949' : '#70452f')
  r(39, 69, 118, 1, dark ? '#a7aaab' : '#e2ac76')
  line(45, 56, 144, 56, brass)
  for (let i = 0; i < 22; i++)
    r(46 + ((i * 31) % 89), 57 + ((i * 5) % 11), 3 + (i % 11), 1, i % 2 ? '#feca742b' : '#52253633')
  r(42, 75, 111, 1, '#381f20')
  r(118, 75, 21, 1, member.color)
  shape(
    [
      [65, 58],
      [112, 58],
      [121, 68],
      [65, 68],
    ],
    '#303642',
  )
  r(75, 60, 23, 4, '#151e28')
  for (let i = 0; i < 7; i++) r(76 + i * 3, 61, 2, 1, '#84939a')
  ellipse(106, 63, 3, 2, '#d2d5ce')
  // Rolled sleeve, cuff and typing hand.
  const ty = active ? tick % 2 : phase % 19 === 4 ? 1 : 0
  shape(
    [
      [44, 47],
      [51, 45],
      [56, 49],
      [60, 58],
      [74, 60],
      [73, 66],
      [51, 65],
      [45, 58],
    ],
    '#161f2e',
  )
  shape(
    [
      [44, 46],
      [51, 45],
      [55, 49],
      [59, 59],
      [71, 60],
      [70, 64],
      [52, 63],
      [45, 56],
    ],
    member.color,
  )
  shape(
    [
      [44, 46],
      [51, 45],
      [55, 49],
      [59, 59],
      [71, 60],
      [70, 64],
      [52, 63],
      [45, 56],
    ],
    '#19233387',
  )
  line(46, 46, 51, 46, '#f6d6a0')
  r(69, 59, 4, 5, '#e8dfcc')
  r(73, 59 - ty, 9, 4, '#df9972')
  r(77, 59 - ty, 7, 2, '#ffd29f')
  if (!market && member.face % 4 === 2) {
    // Folded laptop and a paper notebook.
    shape(
      [
        [86, 38],
        [124, 38],
        [118, 62],
        [81, 62],
      ],
      ink,
    )
    shape(
      [
        [88, 40],
        [122, 40],
        [117, 59],
        [83, 59],
      ],
      '#23394b',
    )
    for (let i = 0; i < 5; i++)
      r(90 - i, 43 + i * 3, 12 + ((i * 7) % 13), 1, i % 2 ? '#83cecf' : '#9aa8cb')
    r(80, 62, 40, 2, '#a2a9b2')
    r(123, 59, 13, 5, '#e8d1ac')
  } else {
    // Ultra-wide monitor. No numbers or synthetic order data.
    ellipse(115, 59, 16, 2, '#19151c88')
    r(104, 57, 22, 2, '#2c3037')
    r(113, 45, 5, 12, ink)
    r(114, 47, 1, 10, '#6d7886')
    r(88, 21, 51, 30, ink)
    r(89, 20, 49, 1, '#b99a79')
    r(87, 22, 1, 28, '#343d51')
    r(90, 23, 46, 25, '#0c2637')
    r(91, 24, 44, 2, '#33637a')
    r(92, 28, 6, 19, '#1c3b4e')
    r(93, 29, 3, 2, member.color)
    if ((market && member.face % 3 !== 1) || (!market && member.face % 3 === 1)) {
      for (let i = 0; i < 3; i++) r(100, 30 + i * 6, 34, 1, '#1d3946')
      for (let i = 0; i < 16; i++) {
        const y = 39 - Math.floor(i * 0.51 + Math.sin(i * 1.6 + member.seat) * 2)
        r(101 + 2 * i, y, 1, 4, i % 4 ? '#54d2b5' : '#f38c74')
        r(101 + 2 * i, 46 - (i % 5), 1, (i % 5) + 1, '#36627c')
      }
    } else {
      for (let i = 0; i < 6; i++) {
        r(101, 28 + i * 3, 4, 1, '#6c9ba8')
        r(
          107,
          28 + i * 3,
          8 + ((i * 7 + member.seat) % 15),
          1,
          [member.color, '#81b4ca', '#86dfc0'][i % 3],
        )
      }
    }
    if (active) r(108 + (phase % 16), 45, 2, 2, '#a2fbe5')
    r(135, 49, 2, 1, '#52dfbd')
    halo(102, 35, 33, active ? '#76e7fd4f' : '#6fceff29')
    // Individual desks have different tools and practical lighting.
  }
  if (market && member.face % 2 === 0) {
    // Vertical companion display for analysts.
    r(143, 49, 4, 11, ink)
    r(137, 13, 23, 40, ink)
    r(139, 15, 19, 35, '#203244')
    r(140, 16, 17, 2, '#dab674')
    for (let n = 0; n < 9; n++) r(141, 21 + n * 3, 4 + ((n * 7) % 12), 1, n % 3 ? '#78bbaa' : '#c2877d')
  } else if (member.face % 3 === 0) plant(p, 146, 65)
  else if (member.face % 3 === 1) {
    r(141, 61, 12, 3, '#402730')
    r(141, 60, 12, 2, '#ecd4a9')
    r(139, 57, 12, 3, '#35555d')
    r(139, 58, 11, 1, '#a4c2bc')
  } else {
    r(138, 62, 12, 2, '#422c28')
    line(145, 61, 151, 37, ink, 2)
    line(151, 37, 143, 30, ink, 2)
    shape(
      [
        [143, 28],
        [149, 31],
        [145, 40],
        [136, 33],
      ],
      '#363d42',
    )
    line(136, 33, 144, 39, '#ffe4a4', 2)
    halo(138, 40, 22, '#ffbd5544')
  }
  ellipse(129, 66, 7, 1, '#562f26')
  r(125, 56, 8, 9, '#dbc099')
  r(125, 57, 4, 7, '#f7e6c9')
  r(126, 56, 6, 1, '#663d2c')
  r(133, 58, 3, 1, '#edcea3')
  r(135, 58, 1, 5, '#ddb68d')
  r(133, 62, 3, 1, '#ddbb91')
}
// Keep desk materials in the same light as the view through the window.
// Each palette has a warm edge, a window reflection and a screen reflection.
const roomLight = [
  ['#ffbb80', '#e7bdb6', '#73d6ff'],
  ['#f6db9f', '#caf1ff', '#64a9dc'],
  ['#edaa6b', '#9eaad6', '#65d5f5'],
]

function mat({ shape, line, r }: Pen, market: boolean, light: number) {
  const edge = market ? '#577282' : '#806451'
  shape(
    [
      [27, 91],
      [148, 91],
      [171, 111],
      [170, 114],
      [5, 114],
      [5, 111],
    ],
    '#0508118a',
  )
  shape(
    [
      [25, 90],
      [148, 90],
      [171, 111],
      [5, 111],
    ],
    edge + 'b0',
  )
  shape(
    [
      [26, 91],
      [147, 91],
      [167, 109],
      [9, 109],
    ],
    market ? '#283542' : '#45353a',
  )
  for (let y = 93; y < 109; y += 2) {
    const inset = 26 - (y - 92)
    r(inset, y, 174 - 2 * inset, 1, '#10151e50')
    for (let x = inset + (y % 4) * 2; x < 171 - inset; x += 7) r(x, y, 3, 1, '#f6e3c50e')
  }
  line(28, 92, 13, 108, edge)
  line(145, 92, 160, 108, edge)
  line(11, 109, 162, 109, roomLight[light][1] + '40')
  shape(
    [
      [33, 94],
      [137, 94],
      [155, 108],
      [23, 108],
    ],
    '#050a18a8',
  )
  for (const x of [44, 97, 148]) r(x - 6, 107, 17, 2, '#0a0b1690')
}

export function drawStation(
  c: Context,
  person: Occupant,
  tick: number,
  market: boolean,
  light = 0,
  selected = false,
) {
  c.clearRect(0, 0, 174, 118)
  const p = pen(c)
  const [rim, reflected, display] = roomLight[light]
  mat(p, market, light)
  chair(p)
  c.save()
  const offset = [0, -3, 3, 1, -2][person.face % 5] || 0
  c.translate(offset, Math.abs(offset))
  colleague(p, person, tick)
  // A cool rim picks out dark hair against the reflected city lights.
  p.line(41, 13, 47, 8, reflected + '99')
  p.line(49, 7, 55, 6, reflected + '96')
  p.line(39, 15, 38, 21, reflected + '80')
  p.r(64, 20, 3, 1, rim + 'a1')
  p.r(66, 24, 1, 5, display + '60')
  if (person.face % 4 === 1) {
    p.line(41, 22, 44, 9, ink, 3)
    p.line(43, 9, 54, 7, ink, 3)
    p.ellipse(47, 28, 6, 7, ink)
    p.ellipse(46, 27, 4, 5, '#596174')
    p.r(44, 24, 2, 5, '#98a5b5')
  }
  c.restore()
  table(p, person, tick, market)
  // Key light catches the desk's bevel and the exposed aluminium on the chair.
  p.line(15, 36, 23, 65, reflected + '70')
  p.line(43, 69, 153, 69, rim + (light === 2 ? '42' : '85'))
  p.line(44, 57, 40, 67, reflected + '9b')
  p.r(88, 66, 13, 1, display + '4b')
  p.r(105, 67, 10, 1, display + '42')
  p.r(43, 76, 10, 1, '#161824aa')
  if (market || person.face % 4 !== 2) {
    p.r(91, 21, 45, 1, reflected + '60')
    p.halo(110, 37, 39, display + (light === 2 ? '35' : '1f'))
  }
  if (light === 2) p.halo(65, 34, 27, display + '30')
  if (selected) {
    // The desk edge is a second locator when adjacent desks have similar names.
    p.r(39, 72, 118, 2, market ? '#ffc968' : '#6dddc4')
    p.r(40, 74, 116, 1, market ? '#ffce5744' : '#54dbc34e')
  }
}

export function drawHead(c: Context, person: Pick<Occupant, 'hair' | 'color' | 'face'>) {
  c.clearRect(0, 0, 56, 56)
  c.save()
  c.translate(-23, 0)
  colleague(pen(c), person, 0)
  c.restore()
}

// Continuous walnut conference table. Each canvas represents one selectable participant.
export function drawParticipant(c: Context, person: Occupant) {
  c.clearRect(0, 0, 110, 115)
  const p = pen(c)
  const { r, line, shape, ellipse } = p
  chair(p)
  colleague(p, person, 0)
  r(0, 56, 110, 21, ink)
  r(0, 57, 110, 11, '#ba7a50')
  r(0, 58, 110, 2, '#f3b475')
  r(0, 69, 110, 6, '#683827')
  r(0, 69, 110, 1, '#ffbf79')
  r(0, 77, 110, 15, '#2a182090')
  r(0, 64, 110, 1, '#b36e40')
  if (person.seat % 2 === 0) {
    shape(
      [
        [65, 58],
        [86, 58],
        [92, 66],
        [66, 66],
      ],
      '#eee2c9',
    )
    line(77, 61, 86, 65, '#48677a', 2)
    r(92, 51, 8, 11, '#f8e8c7')
    r(96, 52, 4, 10, '#ceac93')
    r(92, 51, 8, 1, '#6b4334')
  } else {
    shape(
      [
        [64, 61],
        [83, 61],
        [88, 40],
        [106, 40],
        [100, 64],
        [64, 64],
      ],
      '#151b26',
    )
    shape(
      [
        [84, 60],
        [89, 41],
        [105, 41],
        [99, 60],
      ],
      '#465565',
    )
    r(94, 48, 3, 4, '#bcc5cb')
    r(80, 62, 20, 1, '#859aa5')
  }
  shape(
    [
      [44, 46],
      [51, 45],
      [59, 57],
      [71, 59],
      [70, 65],
      [52, 65],
      [44, 56],
    ],
    ink,
  )
  shape(
    [
      [44, 47],
      [50, 46],
      [58, 58],
      [68, 59],
      [68, 63],
      [53, 63],
      [45, 56],
    ],
    person.color,
  )
  r(66, 59, 3, 5, '#eee4da')
  r(69, 59, 9, 4, '#e8ad88')
  ellipse(78, 61, 2, 2, '#e8ad88')
}
