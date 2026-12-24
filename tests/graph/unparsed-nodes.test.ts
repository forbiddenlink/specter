import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createUnparsedNodes } from '../../src/graph/languages.js'

describe('createUnparsedNodes', () => {
  let dir: string

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'specter-unparsed-'))
  })

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it('leaves out links, very large files, folders and missing files', () => {
    fs.writeFileSync(path.join(dir, 'app.py'), 'a = 1\nb = 2')
    fs.writeFileSync(path.join(dir, 'big.py'), 'x'.repeat(5 * 1024 * 1024))
    fs.symlinkSync(path.join(dir, 'app.py'), path.join(dir, 'link.py'))
    fs.mkdirSync(path.join(dir, 'folder.py'))

    const nodes = createUnparsedNodes(dir, [
      'app.py',
      'big.py',
      'link.py',
      'folder.py',
      'missing.py',
    ])

    expect(nodes.map((n) => [n.filePath, n.lineCount])).toEqual([['app.py', 2]])
  })

  it.skipIf(process.platform === 'win32')('does not wait on a named pipe', () => {
    execFileSync('mkfifo', [path.join(dir, 'pipe.py')])
    expect(createUnparsedNodes(dir, ['pipe.py'])).toEqual([])
  })
})
