// Catch the common forms used in CSS and React styles, including transparent
// borders that acquire a colour only when the step becomes active.
const side = /\bborder-?(?:top|bottom|left|right|(?:inline|block)-?(?:start|end))(?:-?width)?\s*:\s*['"]?(?:[1-9]\d*(?:\.\d+)?px\b|solid\b|thin\b)/i
const inset = /\bbox-?shadow\s*:\s*['"]?inset\s+(?:-?[1-9]\d*px\s+0(?:px)?|0(?:px)?\s+-?[1-9]\d*px)\s+(?:0(?:px)?\b|var\(|#|rgba?\()/i
const bar = /(?:^|[;{\s])(?:width|height|inline-size|block-size)\s*:\s*[1-4]px\b/i
const underline = /\btext-?decoration(?:-?line)?\s*:\s*['"]?underline\b/i

export function decorativeLines(source, css) {
  const hits = []
  // Preserve line numbers and ignore examples in comments.
  const lines = source.replace(/\/\*[\s\S]*?\*\//g, s => s.replace(/[^\n]/g, ' ')).split('\n')
  const original = source.split('\n')
  let selector = ''
  for (const [i, line] of lines.entries()) {
    if (css && line.includes('{')) selector = line.slice(0, line.lastIndexOf('{')).trim()
    const tableCell = css && /(?:^|[\s>])(?:td|th)\b/.test(selector)
    const state = /active|selected|aria-current|aria-pressed|nav|tab|step|button/i.test(selector)
    if (!original[i].includes('例外：') && (
      (!tableCell && side.test(line)) || inset.test(line) ||
      (css && /::?(?:before|after)\b/.test(selector) && bar.test(line)) ||
      (css && state && underline.test(line))
    )) hits.push(i + 1)
    if (css && line.includes('}')) selector = ''
  }
  return hits
}
