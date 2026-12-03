/** Outer markup of every `<tag>…</tag>` block, in document order. */
export function elementsOf(html: string, tagName: string): string[] {
  const pattern = new RegExp(`<${tagName}\\b[^>]*>[\\s\\S]*?</${tagName}>`, 'g')
  return Array.from(html.matchAll(pattern), (match) => match[0])
}

/** Every `<tag …>` opening tag, including void elements such as input. */
export function openingTagsOf(html: string, tagName: string): string[] {
  const pattern = new RegExp(`<${tagName}\\b[^>]*>`, 'g')
  return Array.from(html.matchAll(pattern), (match) => match[0])
}

/** The opening tag of a rendered element (up to its first `>`). */
export function openingTag(element: string): string {
  const end = element.indexOf('>')
  return end === -1 ? element : element.slice(0, end + 1)
}

/**
 * Value of `attribute="…"` on an element's opening tag, independent of
 * attribute order. Undefined when the attribute is absent.
 */
export function attributeValue(element: string, attribute: string): string | undefined {
  const match = new RegExp(`\\b${attribute}="([^"]*)"`, 'i').exec(openingTag(element))
  return match?.[1]
}

/** First element of `tagName` whose markup contains `needle`. */
export function elementContaining(
  html: string,
  tagName: string,
  needle: string,
): string | undefined {
  return elementsOf(html, tagName).find((element) => element.includes(needle))
}
