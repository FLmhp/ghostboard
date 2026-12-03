import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

const css = readFileSync(new URL('../../src/index.css', import.meta.url), 'utf8')

function colorTokens(): Readonly<Record<string, string>> {
  const tokens: Record<string, string> = {}
  for (const match of css.matchAll(/--color-([a-z-]+):\s*(#[0-9a-fA-F]{6})\b/g)) {
    tokens[match[1]!] = match[2]!
  }
  return tokens
}

/** WCAG 2.x channel linearization. */
function linearize(value: number): number {
  const channel = value / 255
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
}

function relativeLuminance(hex: string): number {
  const digits = hex.slice(1)
  const red = Number.parseInt(digits.slice(0, 2), 16)
  const green = Number.parseInt(digits.slice(2, 4), 16)
  const blue = Number.parseInt(digits.slice(4, 6), 16)
  return 0.2126 * linearize(red) + 0.7152 * linearize(green) + 0.0722 * linearize(blue)
}

function contrastRatio(foreground: string, background: string): number {
  const lighter = Math.max(relativeLuminance(foreground), relativeLuminance(background))
  const darker = Math.min(relativeLuminance(foreground), relativeLuminance(background))
  return (lighter + 0.05) / (darker + 0.05)
}

const tokens = colorTokens()

const PAIRS = [
  { foreground: 'text', background: 'background', minimum: 4.5 },
  { foreground: 'text', background: 'surface', minimum: 4.5 },
  { foreground: 'accent', background: 'background', minimum: 4.5 },
  { foreground: 'warning', background: 'background', minimum: 4.5 },
  { foreground: 'error', background: 'background', minimum: 4.5 },
  { foreground: 'focus', background: 'background', minimum: 3 },
  { foreground: 'border', background: 'background', minimum: 3 },
] as const

describe('design token contrast', () => {
  it.each(PAIRS)(
    '--color-$foreground on --color-$background meets $minimum:1',
    ({ foreground, background, minimum }) => {
      const foregroundHex = tokens[foreground]
      const backgroundHex = tokens[background]

      expect(foregroundHex, `missing --color-${foreground} in src/index.css`).toBeDefined()
      expect(backgroundHex, `missing --color-${background} in src/index.css`).toBeDefined()

      const ratio = contrastRatio(foregroundHex!, backgroundHex!)
      expect(
        ratio,
        `${foregroundHex} on ${backgroundHex} is ${ratio.toFixed(2)}:1, below ${minimum}:1`,
      ).toBeGreaterThanOrEqual(minimum)
    },
  )

  it('defines the token names the assertions depend on', () => {
    for (const { foreground, background } of PAIRS) {
      expect(tokens[foreground], `--color-${foreground}`).toMatch(/^#[0-9a-fA-F]{6}$/)
      expect(tokens[background], `--color-${background}`).toMatch(/^#[0-9a-fA-F]{6}$/)
    }
  })
})
