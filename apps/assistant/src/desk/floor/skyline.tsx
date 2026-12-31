'use client'
import { useEffect, useRef } from 'react'

// A single low-resolution skyline. The transparent sky takes the workspace colour.
export function Skyline({ gold = false }: { gold?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = ref.current?.getContext('2d')
    if (!c) return
    c.clearRect(0, 0, 284, 88)
    let seed = 192
    function rand() {
      seed = (seed * 16807) % 2147483647
      return seed / 2147483647
    }
    function rect(x: number, y: number, w: number, h: number, color: string) {
      c!.fillStyle = color
      c!.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h))
    }
    const lights = gold
      ? ['#ffd887', '#cf8859', '#ffe6b5', '#dfb171']
      : ['#70d2c2', '#f8c991', '#6da7aa', '#9fe1c8']
    const shades = gold
      ? ['#393344', '#4e4350', '#776255', '#2e2b37', '#222330']
      : ['#193b42', '#235052', '#376466', '#153137', '#10292f']
    const lit = gold ? '#ffd978' : '#77e5c7'
    for (let n = 0; n < 32; n++)
      rect(18 + rand() * 260, 8 + rand() * 48, 1, 1, n % 4 ? shades[2] : lights[1])
    for (const [x, y] of [
      [69, 29],
      [244, 34],
      [142, 12],
    ]) {
      rect(x - 1, y, 3, 1, lights[1])
      rect(x, y - 1, 1, 3, lights[1])
    }
    for (let x = -6; x <= 6; x++) {
      const h = Math.round(Math.sqrt(39 - x * x))
      rect(167 + x, 22 - h, 1, 2 * h, '#f9ce89')
    }
    for (let r = 0; r < 2; r++)
      for (let x = 24; x < 280; x += 3) {
        const base =
          63 -
          13 * Math.exp(-(((x - 101) / 29) ** 2)) -
          5 * Math.cos((x - 102) / 14) +
          r * 6 +
          rand() * 2
        rect(x, base, 3, 76 - base, shades[r])
      }
    // Namsan observation decks, mast and beacon
    rect(101, 9, 1, 35, shades[2])
    rect(101, 8, 1, 2, '#f39372')
    rect(100, 19, 3, 7, shades[2])
    rect(97, 25, 9, 5, shades[0])
    rect(97, 26, 9, 2, lit)
    rect(99, 30, 5, 2, shades[2])
    rect(100, 31, 3, 17, shades[3])
    rect(100, 31, 1, 16, lights[1])
    for (let layer = 0; layer < 3; layer++) {
      for (let x = 14 + rand() * 14; x < 276;) {
        const width = 3 + Math.floor(rand() * 9)
        const high = 1 + Math.sin((x / 282) * Math.PI)
        const h =
          (8 + rand() * 17 + (x > 181 && x < 226 ? rand() * 14 : 0)) * (high - 1 + 0.15) - layer * 4
        const y = Math.max(29, 74 - Math.max(4, h))
        rect(x, y, width, 77 - y, shades[2 + layer])
        rect(x + width - 2, y, 2, 77 - y, shades[0])
        if (rand() > 0.6) rect(x + 1, y - 2, width * 0.5, 2, shades[2 + layer])
        for (let j = y + 2; j < 74; j += 3)
          for (let i = 1; i < width - 1; i += 3)
            if (rand() > 0.39)
              rect(x + i, j, 1 + Number(rand() > 0.75), 1, lights[Math.floor(rand() * 4)])
        x += width + 1
      }
    }
    for (let y = 21; y < 76; y++) {
      const w = 1 + Math.floor((y - 21) / 11)
      rect(209 - w, y, 2 * w + 1, 1, shades[3])
      rect(209 - w, y, 1, 1, lights[2])
      if (y % 3 === 0) rect(210 - w, y, 2 * w - 1, 1, shades[2])
      if (y % 4 === 0) rect(209, y, w, 1, lights[1])
    }
    rect(0, 76, 284, 12, shades[3])
    for (let x = 0; x < 282; x += 2)
      for (let dy = 0; dy < 11; dy += 2) {
        if (rand() > 0.63)
          rect(x, 76 + dy, rand() * 5, 1, rand() > 0.93 ? lights[1] : shades[Math.floor(rand() * 2)])
      }
    for (let x = 73; x < 208; x++) {
      const y = 63 + Math.floor(Math.sin((((x - 73) % 45) / 45) * Math.PI) * 7)
      rect(x, y, 1, 1, lights[1])
      if ((x - 73) % 5 === 0) rect(x, y + 1, 1, 73 - y, shades[2])
      if ((x - 73) % 45 === 0) rect(x, 61, 2, 17, shades[1])
    }
    rect(50, 73, 186, 2, shades[3])
    rect(61, 73, 165, 1, lights[1])
  }, [gold])
  return <canvas ref={ref} className="ink-sky" width={284} height={88} aria-hidden="true" />
}
