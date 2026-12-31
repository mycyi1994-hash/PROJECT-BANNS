// One source pixel per cell. The keyboard arm is on screen right.
// The chair is a separate foreground layer and covers the lower back.
const light: Record<string, string> = {
  i: '#10152a',
  k: '#e6954b',
  w: '#ffce7a',
  q: '#487f88',
  v: '#92dace',
  a: '#7d4242',
  s: '#c27653',
  p: '#f0ac6c',
  t: '#d9c69b',
  n: '#212942',
  x: '#51576c',
  z: '#9394a1',
}

// Garment values run from indigo core shade through warm folded fabric
// to a cool edge on the sleeve nearest the display.
const clothes = [
  ['#17223f', '#23345a', '#374f7c', '#636080', '#5994aa'], // Luna
  ['#484254', '#726578', '#a58a79', '#e8bf8a', '#9dbeb6'], // Leo
  ['#213440', '#375255', '#57756a', '#948764', '#83b9a0'], // Mint
  ['#151e32', '#243149', '#34455c', '#635267', '#5e8c9e'], // Noah
  ['#522c36', '#834134', '#af5a32', '#d9853a', '#ac9973'], // Rosie
]
const hair = [
  ['#171427', '#2b1b2b', '#49252b', '#6e3729', '#ac5b31'],
  ['#131527', '#1f1e30', '#383041', '#594043', '#985842'],
  ['#321e2c', '#5e302b', '#8b462b', '#b6662e', '#de8b42'],
  ['#111322', '#191c2b', '#302635', '#533336', '#875039'],
  ['#281828', '#43232b', '#68312a', '#904827', '#bb6a2b'],
]

const coat = [
  '.......iaasspi',
  '......kmiiaasi',
  '.....klmlmbbirri',
  '...wklmmmmmbbmbrri',
  '..wlllmmbbbbbbmmbri',
  '.klllmmmbbbddbbmmri',
  'klmlmmmbbbbdddbbmmri',
  'klmmmmbbbddbbddbmmbi',
  'lmmmbbbddbbbbdbbmbri',
  'lmbmbbbbbbbdddbbmbri',
  'mmbbbbbbbdddbdbbmbri',
  'mbbbdbbbddddbbddbbbri',
  'mbbbdddbbbbbbbddbbmbr',
  'mbbbddbbbbbbbdddibmbr',
  'mbbbddbbbbbdddddbbbbr',
  'bbbbddbdddddddddibmbi',
  'bbbdddbbbbbdddddibbbdi',
  '.bbdddbbbdddddddiddbi',
  '.bbdddddddddddddiiiii',
  '.bbdddbbbdddddddi',
  '.bdddddbbbddddddi',
  '..ddiddbbbbdddddi',
  '..ddidddddddddddi',
  '..diiddddddddddi',
  '....iddddddddddi',
  '....iddddddddddi',
  '....iiiiiiiiiiii',
]
const heads = [
  // Centre part, loose waves over the blazer.
  [
    '....wkk43ii',
    '..wk4432231ii',
    '.k4342123211qi',
    '.432210112101q',
    'k421110012100q',
    '4212110001210s',
    '321110001021st',
    '211011000011ap',
    '210011011001st',
    '110121001001sq',
    'i01211001001ai',
    'i112100011001i',
    '.121001012001i',
    '.110001001101i',
    'i010011001100i',
    'i110121100101i',
    'i201011110010i',
    '1100101100001i',
    'i0110001001.i',
    '.i01.00.00i',
    '..i...i..i',
  ],
  // Short swept hair, dark glasses with a glint on the far lens.
  [
    '....k4443ii',
    '..wk4332211ii',
    '..43222110112q',
    '.k32111101011q',
    '.311110000011i',
    '.211000001iist',
    '.110001000piiiv',
    '..0001000asiint',
    '..i000000apisiq',
    '...i11000asssp',
    '....i000aassst',
    '.....iaaaaspi',
    '......assssi',
  ],
  // Jaw-length bob with a curved, tucked-under edge.
  [
    '.....wkk43i',
    '...wk443331i',
    '..k434322231i',
    '.k44322212222q',
    '.433322211122q',
    'k433221121112i',
    '4323211121111s',
    '323221112111st',
    '323221112111ap',
    '322121111111st',
    '221111011011sq',
    '211110110010ai',
    'i11010110000i',
    '.i00000000i',
  ],
  // Over-ear headphones with a softly lit band and a metal hinge.
  [
    '.....kxxznni',
    '...k43iiixqni',
    '..k332111inqni',
    '.k322111001xni',
    '.4111111001nns',
    '.211001000ixnpt',
    '.11000000iiznqt',
    '.i000000inxxxqp',
    '..000000ixnnnqt',
    '..i00000innnnqt',
    '...i0000inxnnisp',
    '....i000aixxqip',
    '.....iaaaanip',
    '......iaaaspi',
  ],
  // Hair gathered above a narrow nape, a copper bun and glasses.
  [
    '...wk43i',
    '..k43312i',
    '..432112i',
    '..3210kwk43i',
    '..i013432221i',
    '...k432211111q',
    '..k3211011121q',
    '..42210101001i',
    '..3210010001st',
    '..21001000piiiv',
    '..i100000asinnq',
    '...i11000apiist',
    '....i0000aassp',
    '.....iaaaassst',
    '......iaaaspi',
  ],
]

const palettes = clothes.map(
  (coat, i) =>
    ({
      ...light,
      ...Object.fromEntries(Array.from('dbmlr', (key, j) => [key, coat[j]])),
      ...Object.fromEntries(hair[i].map((value, j) => [j, value])),
    }) as Record<string, string>,
)

export function deskSprite(ctx: CanvasRenderingContext2D, x: number, y: number, index: number) {
  const person = palettes[index] ? index : 0
  const palette = palettes[person]
  const originX = Math.round(x)
  const originY = Math.round(y)
  function paint(left: number, top: number, rows: string[]) {
    for (let dy = 0; dy < rows.length; dy++) {
      const row = rows[dy]
      for (let dx = 0; dx < row.length;) {
        const cell = row[dx]
        let end = dx + 1
        while (row[end] === cell) end++
        if (palette[cell]) {
          ctx.fillStyle = palette[cell]
          ctx.fillRect(originX + left + dx, originY + top + dy, end - dx, 1)
        }
        dx = end
      }
    }
  }
  ctx.save()
  paint(-9, -14, coat)
  if (person === 1) {
    paint(-4, -14, ['.kl....r', 'kllmlmmrr', 'lmmmllllr', 'mmbbdmmm'])
  } else if (person === 3) {
    paint(-6, -13, ['..kllmmmbbbr', '.lmmmbbbbbdbr', 'lmbbbbbdddbbrr', '.mbdddddddbm', '...bbbbbmb'])
  } else if (person === 4) {
    paint(-4, -13, ['.kllmlmlr', 'klmlmlmbr', '..mbmbmb', '...dbdb'])
  }
  paint(-7, [-25, -24, -24, -25, -26][person], heads[person])
  paint(9, -2, ['......pt', '....rvppt', '..rrmraas', '.mbmbrii', 'mbbbdi', 'bbdi', 'iii'])
  ctx.restore()
}
