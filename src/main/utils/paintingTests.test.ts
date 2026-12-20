import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { deleteTestsForExample, readTests, saveTest, stylesWithTests } from './paintingTests'

const meta = (prompt: string) => ({
  prompt,
  instructions: 'Paint {style}.',
  seconds: 4.2,
  cost: 0.01,
  mediaType: 'image/jpeg',
  createdAt: '2026-12-20T04:00:00.000Z'
})

describe('saved painting tests', () => {
  it('prefers own results and fills in shipped ones for default pictures only', async () => {
    const own = await mkdtemp(join(tmpdir(), 'own-'))
    const shipped = await mkdtemp(join(tmpdir(), 'shipped-'))
    await saveTest(own, 'monet', 0, new Uint8Array([1]), meta('mine'))
    await saveTest(shipped, 'monet', 0, new Uint8Array([2]), meta('shipped 1'))
    await saveTest(shipped, 'monet', 1, new Uint8Array([3]), meta('shipped 2'))
    await saveTest(shipped, 'monet', 2, new Uint8Array([4]), meta('shipped 3'))

    const tests = await readTests(own, shipped, 'monet', [true, true, false, true])
    expect(tests.map((test) => test?.prompt ?? null)).toEqual(['mine', 'shipped 2', null, null])
    expect(tests[0]).toMatchObject({ bundled: false, image: 'data:image/jpeg;base64,AQ==' })
    expect(tests[1]?.bundled).toBe(true)
    expect((await stylesWithTests([own, shipped])).sort()).toEqual(['monet'])

    await deleteTestsForExample(own, 0)
    expect((await readTests(own, shipped, 'monet', [false]))[0]).toBeNull()
  })

  it('ignores style ids that are not safe folder names', async () => {
    const own = await mkdtemp(join(tmpdir(), 'own-'))
    await saveTest(own, '../evil', 0, new Uint8Array([1]), meta('x'))
    expect(await stylesWithTests([own])).toEqual([])
    expect(await readTests(own, own, '../evil', [true])).toEqual([null])
  })
})
