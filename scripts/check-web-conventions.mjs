#!/usr/bin/env node
// Mechanical checks from docs/frontend-style.md. Layout still needs visual review.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { decorativeLines } from './web-decoration.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const src = path.join(root, 'apps', 'web', 'src')
const skipDirs = new Set(['node_modules', 'dist', '.vite', '__pycache__'])

function walk(dir) {
  const out = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (!skipDirs.has(entry.name)) out.push(...walk(full))
    } else if (/\.(css|tsx?|jsx?)$/.test(entry.name)) {
      out.push(full)
    }
  }
  return out
}

const cssSize = /font-size\s*:\s*[0-9.]+(px|rem|em)\b/
const inlineStringSize = /fontSize\s*:\s*['"`]\s*[0-9.]+(px|rem|em)/
const inlineNumberSize = /fontSize\s*=\s*\{\s*[0-9]/
const exception = '例外'

const files = walk(src)
const violations = []
for (const file of files) {
  const rel = path.relative(root, file).split(path.sep).join('/')
  const name = path.basename(file)
  if (name === 'tokens.css') continue
  const source = fs.readFileSync(file, 'utf8')
  const lines = source.split(/\r?\n/)
  for (const line of decorativeLines(source, file.endsWith('.css'))) {
    violations.push(rel + ':' + line + '  装饰细线请改用底色、字重或间距。' + lines[line - 1].trim().slice(0, 100))
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (line.includes(exception)) continue
    const hit = file.endsWith('.css')
      ? cssSize.test(line)
      : inlineStringSize.test(line) || inlineNumberSize.test(line)
    if (hit) violations.push(`${rel}:${i + 1}  ${line.trim().slice(0, 140)}`)
  }
}

if (violations.length > 0) {
  console.error('Web convention violations: use font tokens and avoid decorative lines. See docs/frontend-style.md.')
  console.error('Fix the line, or mark a deliberate exception on the same line: /* 例外：reason */')
  for (const item of violations) console.error('  ' + item)
  process.exit(1)
}
console.log(`Web conventions OK: scanned ${files.length} files under apps/web/src.`)
