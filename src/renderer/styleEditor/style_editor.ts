import { createApp } from 'vue'
import StyleEditor from './StyleEditor.vue'

// Styles live in styleEditor.css, injected by the preload: a <style> block here would make Vite
// emit a style.css that overwrites the overlay's own.
createApp(StyleEditor).mount('#app')
