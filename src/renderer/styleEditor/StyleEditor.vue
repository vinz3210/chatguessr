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
        <button class="btn" @click="addStyle()">+ Add style</button>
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
            <span v-if="resultsFor(style.id).some((result) => result?.ok)" class="dot" />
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
            <button class="btn danger" @click="removeSelected()">Delete style</button>
          </div>
        </section>
        <section v-else class="card muted">Pick a style on the left, or add one.</section>

        <section class="examples">
          <div class="row">
            <h2>Examples</h2>
            <span class="muted small">Hover a painting to see the original.</span>
            <span class="grow" />
            <button class="btn" :disabled="capturing" @click="captureDefaults()">
              {{ capturing ? 'Loading Street View…' : 'Load the 4 default spots' }}
            </button>
          </div>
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
                <div v-if="pending[index]" class="example__busy">Painting…</div>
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
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef } from 'vue'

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

function addStyle() {
  const style: PaintingStyle = {
    id: `custom-${Date.now().toString(36)}`,
    label: 'New style',
    prompt: '',
    enabled: true
  }
  styles.value = [...styles.value, style]
  selectedId.value = style.id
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

// Test runs, per style and example. Kept until the window closes.
type TestEntry = PaintingTestResult & { url?: string }
const results = shallowRef(new Map<string, (TestEntry | undefined)[]>())
const pending = shallowRef<boolean[]>([])
const testing = computed(() => pending.value.some(Boolean))

const resultsFor = (styleId: string) => results.value.get(styleId) ?? []
const resultOf = (index: number) =>
  selectedId.value ? resultsFor(selectedId.value)[index] : undefined
const resultUrl = (index: number) => {
  const result = resultOf(index)
  return result?.ok ? result.url : undefined
}
const resultError = (index: number) => {
  const result = resultOf(index)
  return result && !result.ok ? result.error : ''
}
const resultInfo = (index: number) => {
  const result = resultOf(index)
  if (!result?.ok) return ''
  const cost = result.cost === undefined ? '' : ` · $${result.cost.toFixed(3)}`
  return `${result.seconds.toFixed(1)}s${cost}`
}
const testHint = computed(() => {
  const count = examples.value.filter((example) => example.image).length
  return `${count} image${count === 1 ? '' : 's'}, each billed like one round`
})

function setResult(styleId: string, index: number, entry: TestEntry | undefined) {
  const list = [...resultsFor(styleId)]
  const old = list[index]
  if (old?.ok && old.url) URL.revokeObjectURL(old.url)
  list[index] = entry
  const next = new Map(results.value)
  next.set(styleId, list)
  results.value = next
}

function setPending(index: number, value: boolean) {
  const next = [...pending.value]
  next[index] = value
  pending.value = next
}

async function testSelected() {
  const style = selected.value
  if (!style || testing.value) return
  await save()
  const styleId = style.id
  const prompt = style.prompt
  await Promise.all(
    examples.value.map(async (example, index) => {
      if (!example.image) return
      setPending(index, true)
      setResult(styleId, index, undefined)
      const result = await api.testExample(index, { prompt }, instructions.value)
      const entry: TestEntry = result.ok
        ? {
            ...result,
            url: URL.createObjectURL(new Blob([result.image], { type: result.mediaType }))
          }
        : result
      setResult(styleId, index, entry)
      setPending(index, false)
    })
  )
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
  } catch (err) {
    captureErrors.value = [err instanceof Error ? err.message : String(err)]
  } finally {
    capturing.value = false
  }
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
    // Old test results were made from the previous picture.
    for (const styleId of results.value.keys()) setResult(styleId, index, undefined)
  } catch (err) {
    captureErrors.value = [err instanceof Error ? err.message : String(err)]
  }
}

onBeforeUnmount(() => {
  for (const list of results.value.values()) {
    for (const result of list) if (result?.ok && result.url) URL.revokeObjectURL(result.url)
  }
})
</script>
