import { describe, expect, it } from 'vitest'
import path from 'node:path'
import os from 'node:os'
import { portableDataLocation } from '../src/main/paths'

describe('portable data location', () => {
  it('resolves beside the program regardless of the current working directory and follows a moved folder', () => {
    const before = path.join(os.tmpdir(), 'winotypo-test-old', 'program')
    const after = path.join(os.tmpdir(), 'winotypo-test-new', 'program')
    expect(portableDataLocation(before)).toEqual({
      dataPath: './data',
      dataDirectory: path.join(before, 'data'),
    })
    expect(portableDataLocation(after).dataDirectory).toBe(path.join(after, 'data'))
    expect(portableDataLocation(after, '../writing').dataDirectory).toBe(path.resolve(after, '../writing'))
    const absolute = path.join(os.tmpdir(), 'fixed-data')
    expect(portableDataLocation(after, absolute).dataDirectory).toBe(absolute)
  })
})
