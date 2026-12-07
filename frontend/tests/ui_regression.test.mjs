import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

test('AppLayout header Try demo account button does not use undefined xs: breakpoint', () => {
  const appLayoutPath = path.resolve(import.meta.dirname, '..', 'src', 'components', 'AppLayout.jsx')
  const tailwindPath = path.resolve(import.meta.dirname, '..', 'tailwind.config.js')
  const src = fs.readFileSync(appLayoutPath, 'utf8')
  const tw = fs.readFileSync(tailwindPath, 'utf8')

  const hasXsBreakpoint = /\bxs\s*:/.test(tw)
  if (!hasXsBreakpoint) {
    assert.equal(/\bxs:flex\b/.test(src), false, 'AppLayout.jsx uses hidden xs:flex without xs breakpoint in tailwind.config.js')
  }
  assert.match(src, /Try demo account/)
})
