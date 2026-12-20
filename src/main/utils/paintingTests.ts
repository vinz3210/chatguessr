import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

/**
 * Style editor test paintings, kept on disk so they can be looked at again without paying for
 * them. Layout, both for the user's own results and for the ones shipped with the app:
 *   <dir>/<styleId>/example-<n>.jpg   the painting
 *   <dir>/<styleId>/example-<n>.json  how it was made (SavedTestMeta)
 */

type SavedTestMeta = {
  prompt: string
  instructions: string
  seconds: number
  cost?: number
  mediaType: string
  createdAt: string
}

// Style ids become folder names; custom ids are `custom-<base36>`, defaults are kebab-case.
const SAFE_ID = /^[a-z0-9-]{1,64}$/i

const base = (dir: string, styleId: string, index: number) =>
  join(dir, styleId, `example-${index + 1}`)

export async function saveTest(
  dir: string,
  styleId: string,
  index: number,
  image: Uint8Array,
  meta: SavedTestMeta
) {
  if (!SAFE_ID.test(styleId)) return
  await mkdir(join(dir, styleId), { recursive: true })
  await writeFile(`${base(dir, styleId, index)}.jpg`, image)
  await writeFile(`${base(dir, styleId, index)}.json`, JSON.stringify(meta, null, 2))
}

async function readTest(
  dir: string,
  styleId: string,
  index: number,
  bundled: boolean
): Promise<SavedPaintingTest | null> {
  try {
    const meta = JSON.parse(
      await readFile(`${base(dir, styleId, index)}.json`, 'utf8')
    ) as SavedTestMeta
    const image = await readFile(`${base(dir, styleId, index)}.jpg`)
    return {
      image: `data:${meta.mediaType || 'image/jpeg'};base64,${image.toString('base64')}`,
      prompt: String(meta.prompt ?? ''),
      instructions: String(meta.instructions ?? ''),
      seconds: Number(meta.seconds) || 0,
      cost: typeof meta.cost === 'number' ? meta.cost : undefined,
      createdAt: String(meta.createdAt ?? ''),
      bundled
    }
  } catch {
    return null
  }
}

/**
 * The saved tests of one style, one entry per example. The user's own results win; the shipped
 * ones fill in for examples that still show the default picture (`useBundled[index]`).
 */
export async function readTests(
  ownDir: string,
  bundledDir: string,
  styleId: string,
  useBundled: boolean[]
): Promise<(SavedPaintingTest | null)[]> {
  if (!SAFE_ID.test(styleId)) return useBundled.map(() => null)
  return Promise.all(
    useBundled.map(
      async (bundled, index) =>
        (await readTest(ownDir, styleId, index, false)) ??
        (bundled ? await readTest(bundledDir, styleId, index, true) : null)
    )
  )
}

/** Style ids that have at least one saved test, in either folder. */
export async function stylesWithTests(dirs: string[]): Promise<string[]> {
  const ids = new Set<string>()
  for (const dir of dirs) {
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) if (entry.isDirectory()) ids.add(entry.name)
  }
  return [...ids]
}

/** Forgets the user's results for one example, e.g. after its picture was replaced. */
export async function deleteTestsForExample(dir: string, index: number) {
  for (const styleId of await stylesWithTests([dir])) {
    await rm(`${base(dir, styleId, index)}.jpg`, { force: true })
    await rm(`${base(dir, styleId, index)}.json`, { force: true })
  }
}
