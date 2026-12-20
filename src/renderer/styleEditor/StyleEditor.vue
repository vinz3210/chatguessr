<template>
  <div class="editor">
    <header class="editor__header">
      <div>
        <h1>Painting styles</h1>
        <p class="muted">
          Each round is painted in one of the ticked styles, picked at random.
          <span v-if="settings">
            Model: {{ settings.aiPaintingModel }} · {{ settings.aiPaintingResolution }}
          </span>
        </p>
      </div>
      <div class="row">
        <span v-if="saveState" class="muted">{{ saveState }}</span>
        <button class="btn" @click="openNewStyle()">+ Add style</button>
        <button class="btn danger" @click="resetAll()">Reset to defaults</button>
      </div>
    </header>

    <div class="editor__body">
      <aside class="styles">
        <p class="muted small">{{ enabledCount }} of {{ styles.length }} ticked</p>
        <ul>
          <li
            v-for="style of styles"
            :key="style.id"
            :class="{ selected: style.id === selectedId }"
            @click="selectedId = style.id"
          >
            <input
              type="checkbox"
              :checked="style.enabled"
              title="Use this style in rounds"
              @click.stop
              @change="toggle(style)"
            />
            <span class="styles__label">{{ style.label || 'Untitled style' }}</span>
            <span v-if="testedStyles.has(style.id)" class="dot" title="Has test paintings" />
          </li>
        </ul>
        <div class="row small">
          <button class="btn small" @click="setAll(true)">Tick all</button>
          <button class="btn small" @click="setAll(false)">Untick all</button>
        </div>
      </aside>

      <main class="detail">
        <section v-if="selected" class="card">
          <label class="field">
            <span>Name (shown on the painting)</span>
            <input v-model="selected.label" maxlength="80" @input="scheduleSave()" />
          </label>
          <label class="field">
            <span>Prompt (replaces {style} in the instructions below)</span>
            <textarea v-model="selected.prompt" rows="3" @input="scheduleSave()" />
          </label>
          <p v-if="refineError" class="error small">{{ refineError }}</p>
          <div class="row">
            <button
              class="btn primary"
              :disabled="testing || !selected.prompt.trim() || !hasExamples"
              @click="testSelected()"
            >
              {{ testing ? 'Painting…' : `Test on the ${examples.length} examples` }}
            </button>
            <span class="muted small">{{ testHint }}</span>
            <span class="grow" />
            <button class="btn" :disabled="refining" @click="refineSelected()">
              {{ refining ? 'Refining…' : '✨ Refine with AI' }}
            </button>
            <button class="btn danger" @click="removeSelected()">Delete style</button>
          </div>
        </section>
        <section v-else class="card muted">Pick a style on the left, or add one.</section>

        <section class="examples">
          <div class="row">
            <h2>Examples</h2>
            <span class="muted small">Hover a painting to see the original.</span>
            <span class="grow" />
            <button v-if="allProgress && testing" class="btn" @click="stopTestAll()">Stop</button>
            <button class="btn" :disabled="testing || !hasExamples" @click="testAll()">
              Test all styles
            </button>
            <button class="btn" :disabled="capturing" @click="captureDefaults()">
              {{ capturing ? 'Loading Street View…' : 'Load the 4 default spots' }}
            </button>
          </div>
          <p v-if="allProgress" class="muted small">{{ allProgress }}</p>
          <p v-for="problem of captureErrors" :key="problem" class="error small">{{ problem }}</p>

          <div class="examples__grid">
            <figure v-for="(example, index) of examples" :key="index" class="example">
              <div class="example__frame">
                <img
                  v-if="resultUrl(index)"
                  class="example__painting"
                  :src="resultUrl(index)!"
                  alt=""
                />
                <img v-if="example.image" class="example__original" :src="example.image" alt="" />
                <div v-else class="example__empty muted">
                  No picture yet. Load the default spots or choose an image.
                </div>
                <div v-if="isPending(index)" class="example__busy">Painting…</div>
              </div>
              <figcaption class="row small">
                <strong>{{ example.label }}</strong>
                <span v-if="resultInfo(index)" class="muted">{{ resultInfo(index) }}</span>
                <span v-if="resultError(index)" class="error">{{ resultError(index) }}</span>
                <span class="grow" />
                <label class="btn small">
                  Choose image…
                  <input type="file" accept="image/*" hidden @change="chooseImage(index, $event)" />
                </label>
              </figcaption>
            </figure>
          </div>
        </section>

        <details class="card">
          <summary>Instructions sent with every style</summary>
          <p class="muted small">
            {style} is replaced with the style's prompt. These keep the painting true to the scene,
            so the location stays guessable.
          </p>
          <textarea v-model="instructions" rows="7" @input="scheduleSave()" />
          <div class="row">
            <button class="btn small" @click="resetInstructions()">
              Reset instructions to default
            </button>
          </div>
        </details>
      </main>
    </div>

    <div v-if="draft" class="dialog" @keydown.esc="draft = null" @click.self="draft = null">
      <form class="dialog__card card" @submit.prevent="addDraft()">
        <h2>New style</h2>
        <label class="field">
          <span>Name (shown on the painting)</span>
          <input
            v-model="draft.label"
            maxlength="80"
            placeholder="e.g. after Rembrandt"
            autofocus
          />
        </label>
        <label class="field">
          <span>Prompt: what the painting should look like</span>
          <textarea
            v-model="draft.prompt"
            rows="4"
            placeholder="e.g. dark oil painting with dramatic light, like a Dutch master"
          />
        </label>
        <p class="muted small">
          Rough ideas are fine: "Refine with AI" turns them into a full style prompt, which you can
          still edit.
        </p>
        <p v-if="refineError" class="error small">{{ refineError }}</p>
        <div class="row">
          <button
            type="button"
            class="btn"
            :disabled="refining || (!draft.label.trim() && !draft.prompt.trim())"
            @click="refineDraft()"
          >
            {{ refining ? 'Refining…' : '✨ Refine with AI' }}
          </button>
          <span class="grow" />
          <button type="button" class="btn" @click="draft = null">Cancel</button>
          <button type="submit" class="btn primary" :disabled="!draft.prompt.trim()">
            Add style
          </button>
        </div>
      </form>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'

const api = window.styleEditorApi

const SAVE_DELAY_MS = 400
// Downscale chosen images like the round capture does.
const MAX_EXAMPLE_WIDTH = 2560

const styles = ref<PaintingStyle[]>([])
const instructions = shallowRef('')
const selectedId = shallowRef<string | null>(null)
const settings = shallowRef<Settings | null>(null)
const examples = shallowRef<PaintingExample[]>([])
const saveState = shallowRef('')

const selected = computed(
  () => styles.value.find((candidate) => candidate.id === selectedId.value) ?? null
)
const enabledCount = computed(() => styles.value.filter((style) => style.enabled).length)
const hasExamples = computed(() => examples.value.some((example) => example.image))

function applySet(set: PaintingStyleSet) {
  styles.value = set.styles
  instructions.value = set.instructions
  if (!styles.value.some((style) => style.id === selectedId.value)) {
    selectedId.value = styles.value[0]?.id ?? null
  }
}

async function load() {
  const [set, savedSettings, savedExamples] = await Promise.all([
    api.getStyles(),
    api.getSettings(),
    api.getExamples()
  ])
  applySet(set)
  settings.value = savedSettings
  examples.value = savedExamples
}
load()
// Model and resolution live in the main settings; follow changes made there.
window.addEventListener('focus', async () => {
  settings.value = await api.getSettings()
})

let saveTimer: ReturnType<typeof setTimeout> | undefined
function scheduleSave() {
  saveState.value = 'Saving…'
  clearTimeout(saveTimer)
  saveTimer = setTimeout(save, SAVE_DELAY_MS)
}
async function save() {
  clearTimeout(saveTimer)
  // Plain copies: reactive proxies can't cross IPC.
  await api.saveStyles({
    styles: styles.value.map((style) => ({ ...style })),
    instructions: instructions.value
  })
  saveState.value = 'Saved'
}
// Don't lose an edit made just before closing the window.
window.addEventListener('beforeunload', () => {
  if (saveState.value === 'Saving…') save()
})

function toggle(style: PaintingStyle) {
  style.enabled = !style.enabled
  scheduleSave()
}

function setAll(enabled: boolean) {
  for (const style of styles.value) style.enabled = enabled
  scheduleSave()
}

// "Add style" asks for the style first, with an optional AI pass over the prompt.
const draft = ref<{ label: string; prompt: string } | null>(null)
const refining = shallowRef(false)
const refineError = shallowRef('')

function openNewStyle() {
  refineError.value = ''
  draft.value = { label: '', prompt: '' }
}

async function refine(idea: { label: string; prompt: string }) {
  refining.value = true
  refineError.value = ''
  try {
    const result = await api.refineStyle({ label: idea.label, prompt: idea.prompt })
    if (!result.ok) {
      refineError.value = result.error
      return null
    }
    return result.style
  } finally {
    refining.value = false
  }
}

async function refineDraft() {
  if (!draft.value) return
  const style = await refine(draft.value)
  if (!style || !draft.value) return
  draft.value.prompt = style.prompt
  if (!draft.value.label.trim() && style.label) draft.value.label = style.label
}

async function refineSelected() {
  const style = selected.value
  if (!style) return
  const refined = await refine(style)
  if (!refined || selected.value !== style) return
  style.prompt = refined.prompt
  scheduleSave()
}

function addDraft() {
  if (!draft.value?.prompt.trim()) return
  const style: PaintingStyle = {
    id: `custom-${Date.now().toString(36)}`,
    label: draft.value.label.trim() || 'New style',
    prompt: draft.value.prompt.trim(),
    enabled: true
  }
  styles.value = [...styles.value, style]
  selectedId.value = style.id
  draft.value = null
  scheduleSave()
}

function removeSelected() {
  const style = selected.value
  if (!style || !confirm(`Delete "${style.label || 'Untitled style'}"?`)) return
  const index = styles.value.findIndex((candidate) => candidate.id === style.id)
  styles.value = styles.value.filter((candidate) => candidate.id !== style.id)
  selectedId.value = styles.value[Math.min(index, styles.value.length - 1)]?.id ?? null
  scheduleSave()
}

async function resetAll() {
  const question =
    'Replace all styles and the instructions with the defaults? Your own styles and edits are lost.'
  if (!confirm(question)) return
  clearTimeout(saveTimer)
  applySet(await api.resetStyles())
  saveState.value = 'Defaults restored'
}

async function resetInstructions() {
  instructions.value = await api.getDefaultInstructions()
  await save()
}

// Test paintings, per style and example. Saved on disk by the main process, so they survive a
// restart; the default styles also come with paintings of the default spots.
const saved = shallowRef(new Map<string, (SavedPaintingTest | null)[]>())
const failures = shallowRef(new Map<string, string[]>())
const testedStyles = shallowRef(new Set<string>())
const pendingTests = shallowRef(new Set<string>())
const pendingKey = (styleId: string, index: number) => `${styleId}:${index}`

const savedFor = (styleId: string) => saved.value.get(styleId) ?? []
const resultOf = (index: number) =>
  selectedId.value ? (savedFor(selectedId.value)[index] ?? null) : null
const resultUrl = (index: number) => resultOf(index)?.image
const resultError = (index: number) =>
  selectedId.value ? (failures.value.get(selectedId.value)?.[index] ?? '') : ''
const isPending = (index: number) =>
  !!selectedId.value && pendingTests.value.has(pendingKey(selectedId.value, index))
const testing = computed(() => pendingTests.value.size > 0)

/** Whether a saved test was painted with the style's prompt and the instructions as they are now. */
const isCurrent = (test: SavedPaintingTest, style: PaintingStyle) =>
  test.prompt === style.prompt && test.instructions === instructions.value

const resultInfo = (index: number) => {
  const test = resultOf(index)
  if (!test) return ''
  const parts = [`${test.seconds.toFixed(1)}s`]
  if (test.cost !== undefined) parts.push(`$${test.cost.toFixed(3)}`)
  if (test.bundled) parts.push('shipped with the app')
  else if (test.createdAt) parts.push(new Date(test.createdAt).toLocaleDateString())
  if (selected.value && !isCurrent(test, selected.value)) parts.push('older prompt')
  return parts.join(' · ')
}
const testHint = computed(() => {
  const count = examples.value.filter((example) => example.image).length
  return `${count} image${count === 1 ? '' : 's'}, each billed like one round`
})

function setSaved(styleId: string, index: number, test: SavedPaintingTest | null) {
  const list = [...savedFor(styleId)]
  list[index] = test
  saved.value = new Map(saved.value).set(styleId, list)
  if (test) testedStyles.value = new Set(testedStyles.value).add(styleId)
}

function setFailure(styleId: string, index: number, error: string) {
  const list = [...(failures.value.get(styleId) ?? [])]
  list[index] = error
  failures.value = new Map(failures.value).set(styleId, list)
}

function setPending(styleId: string, index: number, value: boolean) {
  const next = new Set(pendingTests.value)
  if (value) next.add(pendingKey(styleId, index))
  else next.delete(pendingKey(styleId, index))
  pendingTests.value = next
}

async function loadSaved(styleId: string, refresh = false) {
  if (!refresh && saved.value.has(styleId)) return
  const tests = await api.getSavedTests(styleId)
  saved.value = new Map(saved.value).set(styleId, tests)
}
watch(selectedId, (id) => {
  if (id) loadSaved(id)
})
api.stylesWithSavedTests().then((ids) => {
  testedStyles.value = new Set([...testedStyles.value, ...ids])
})

async function testStyle(style: PaintingStyle) {
  const styleId = style.id
  const prompt = style.prompt
  await Promise.all(
    examples.value.map(async (example, index) => {
      if (!example.image) return
      setPending(styleId, index, true)
      setFailure(styleId, index, '')
      const result = await api.testExample(index, { id: styleId, prompt }, instructions.value)
      if (result.ok) setSaved(styleId, index, result.test)
      else setFailure(styleId, index, result.error)
      setPending(styleId, index, false)
    })
  )
}

async function testSelected() {
  const style = selected.value
  if (!style || testing.value) return
  await save()
  await testStyle(style)
}

// "Test all": every ticked style (or every style when none is ticked) that lacks an up-to-date
// painting of an example.
const allProgress = shallowRef('')
let stopAll = false
async function testAll() {
  if (testing.value) return
  await save()
  const withPrompt = styles.value.filter((style) => style.prompt.trim())
  const ticked = withPrompt.filter((style) => style.enabled)
  const candidates = ticked.length > 0 ? ticked : withPrompt
  const pictures = examples.value.filter((example) => example.image).length
  await Promise.all(candidates.map((style) => loadSaved(style.id)))
  const todo = candidates.filter((style) =>
    examples.value.some((example, index) => {
      if (!example.image) return false
      const test = savedFor(style.id)[index]
      return !test || !isCurrent(test, style)
    })
  )
  if (todo.length === 0) {
    allProgress.value = 'Every style already has up-to-date paintings.'
    return
  }
  const images = todo.length * pictures
  const question = `Paint ${todo.length} styles on ${pictures} examples (${images} images)? Each image is billed like one round.`
  if (!confirm(question)) return
  stopAll = false
  for (const [number, style] of todo.entries()) {
    if (stopAll) break
    selectedId.value = style.id
    allProgress.value = `Style ${number + 1} of ${todo.length}: ${style.label}`
    await testStyle(style)
  }
  allProgress.value = stopAll ? 'Stopped.' : `Done: painted ${todo.length} styles.`
}
const stopTestAll = () => {
  stopAll = true
  allProgress.value = 'Stopping after this style…'
}

const capturing = shallowRef(false)
const captureErrors = shallowRef<string[]>([])
async function captureDefaults() {
  capturing.value = true
  captureErrors.value = []
  try {
    const { examples: next, errors } = await api.captureDefaultExamples()
    examples.value = next
    captureErrors.value = errors
    await reloadAllSaved()
  } catch (err) {
    captureErrors.value = [err instanceof Error ? err.message : String(err)]
  } finally {
    capturing.value = false
  }
}

async function reloadAllSaved() {
  const ids = [...saved.value.keys()]
  saved.value = new Map()
  await Promise.all(ids.map((id) => loadSaved(id, true)))
}

async function chooseImage(index: number, event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  try {
    const bitmap = await createImageBitmap(file)
    const scale = Math.min(1, MAX_EXAMPLE_WIDTH / bitmap.width)
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bitmap.width * scale)
    canvas.height = Math.round(bitmap.height * scale)
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    examples.value = await api.setExample(index, canvas.toDataURL('image/jpeg', 0.9))
    // Saved tests were painted from the previous picture; main has dropped them.
    await reloadAllSaved()
  } catch (err) {
    captureErrors.value = [err instanceof Error ? err.message : String(err)]
  }
}
</script>
