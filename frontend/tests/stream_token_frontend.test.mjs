import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const srcDir = path.resolve(import.meta.dirname, '..', 'src')

function walkFiles(dir) {
  const out = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...walkFiles(full))
    else if (/\.(js|jsx|ts|tsx)$/.test(entry.name)) out.push(full)
  }
  return out
}

test('No frontend source file appends main JWT (?token=) to any URL', () => {
  const files = walkFiles(srcDir)
  assert.ok(files.length > 0)
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8')
    assert.equal(
      /\?token=|(?:\?|&)stream_token=\$\{encodeURIComponent\(token\)\}/.test(text),
      false,
      `${path.relative(srcDir, file)} must not append ?token= or main JWT to URLs`
    )
    assert.equal(
      /new EventSource\(/.test(text),
      false,
      `${path.relative(srcDir, file)} must use fetch-based streamJobEvents instead of EventSource URL tokens`
    )
  }
})

test('useStreamMediaSrc implements proactive TTL refresh and error-recovery currentTime restoration', () => {
  const hookSrc = fs.readFileSync(path.join(srcDir, 'hooks', 'useStreamMediaSrc.ts'), 'utf8')
  assert.match(hookSrc, /getStreamMediaUrl/)
  assert.match(hookSrc, /\(expiresInS \|\| 300\) \* 750/)
  assert.match(hookSrc, /el\.currentTime = pending\.time/)
  assert.match(hookSrc, /addEventListener\('error'/)
})
