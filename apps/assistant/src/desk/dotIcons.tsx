import type { ReactElement, SVGProps } from 'react'

type Props = SVGProps<SVGSVGElement> & { size?: number | string }
export type DotIcon = (props: Props) => ReactElement

// Each row maps to ten pixels. Merge contiguous pixels once per glyph so
// every instance draws just one path with no fractional strokes.
function glyph(rows: string): DotIcon {
  const runs: string[] = []
  rows
    .trim()
    .split(/\s+/)
    .forEach((row, y) => {
      const ink = /#+/g
      let match: RegExpExecArray | null
      while ((match = ink.exec(row))) {
        runs.push(`M${match.index} ${y}h${match[0].length}v1H${match.index}z`)
      }
    })
  const path = runs.join('')
  return function PixelIcon({ size = 20, ...props }) {
    return (
      <svg
        aria-hidden="true"
        width={size}
        height={size}
        viewBox="0 0 10 10"
        shapeRendering="crispEdges"
        fill="currentColor"
        stroke="none"
        {...props}
      >
        <path d={path} />
      </svg>
    )
  }
}

export const StudioIcon = glyph(`
  ...#######
  ...#.....#
  ...#.#.#.#
  ####.....#
  #..#.#.#.#
  #..#.....#
  #..#.#.#.#
  #..#.....#
  #..#..#..#
  ##########
`)
