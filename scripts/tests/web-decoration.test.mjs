import assert from 'node:assert/strict'
import test from 'node:test'
import { decorativeLines } from '../web-decoration.mjs'

test('rejects nav bars, step edges, callout rails, selected links and inset markers', () => {
  const css = [
    '.topnav-item::after {',
    '  height: 2px;',
    '}',
    '.steps button { border-bottom: 2px solid transparent; }',
    '.notice { border-inline-start: 3px solid var(--accent); }',
    '.course a[aria-current] { text-decoration: underline; }',
    '.chat.active { box-shadow: inset 2px 0 0 var(--accent); }',
    '.item { box-shadow: inset 0 -1px var(--accent); }'
  ]
  assert.deepEqual(decorativeLines(css.join('\n'), true), [2, 4, 5, 6, 7, 8])
})

test('checks React styles without treating selectors in copy as active CSS', () => {
  assert.deepEqual(decorativeLines("style={{ borderLeft: '2px solid red' }}", false), [1])
  assert.deepEqual(decorativeLines("style={{ boxShadow: 'inset 0 -2px 0 black' }}", false), [1])
})

test('keeps focus, table rules, icons, inline links and neutral control outlines', () => {
  const css = [
    'button:focus-visible { outline: 2px solid var(--accent); }',
    '.table > tr > td { border-bottom: 1px solid var(--border-subtle); }',
    '.icon::before { border-right: 1px solid currentColor; /* 例外：箭头 */ }',
    '.tab { border-bottom: 0; box-shadow: inset 0 0 0 1px var(--border-default); }',
    '.article a { text-decoration: underline; }',
    '/* border-left: 1px solid red; */'
  ]
  assert.deepEqual(decorativeLines(css.join('\n'), true), [])
})
