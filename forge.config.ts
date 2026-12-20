import type { ForgeConfig } from '@electron-forge/shared-types'
import { MakerSquirrel } from '@electron-forge/maker-squirrel'
import { MakerZIP } from '@electron-forge/maker-zip'
import { MakerDeb } from '@electron-forge/maker-deb'
import { VitePlugin } from '@electron-forge/plugin-vite'
import { PublisherGithub } from '@electron-forge/publisher-github'

const config: ForgeConfig = {
  packagerConfig: {
    asar: {
      // sherpa-onnx.node loads onnxruntime.dll & co. from its own folder, so those files have to
      // exist on disk rather than inside the archive.
      unpack: '**/node_modules/sherpa-onnx-*/**'
    },
    icon: 'build/icon',
    // Style editor test paintings shipped with the app (see assets/painting-tests/README.md).
    extraResource: ['assets/painting-tests', 'assets/painting-examples'],
    executableName: 'chatguessr'
  },
  makers: [
    new MakerSquirrel({
      name: 'chatguessr',
      setupIcon: 'build/icon.ico',
      loadingGif: 'build/icon_installer.gif',
      iconUrl: 'file://build/icon.ico'
    }),
    new MakerZIP({}, ['darwin']),
    new MakerDeb({
      options: {
        bin: 'chatguessr'
      }
    })
  ],
  publishers: [
    new PublisherGithub({
      repository: {
        owner: 'tzhf',
        name: 'chatguessr'
      }
    })
  ],
  plugins: [
    new VitePlugin({
      build: [
        // `entry` is just an alias for `build.lib.entry` in the corresponding file of `config`.
        {
          entry: 'src/main/main.ts',
          config: 'vite.main.config.ts'
        },
        // Runs in an Electron utility process so text-to-speech can't stall the main process.
        {
          entry: 'src/main/tts/ttsWorker.ts',
          config: 'vite.main.config.ts'
        },
        { entry: 'src/preload/preload.ts' },
        {
          entry: 'src/renderer/renderer.ts',
          config: 'vite.renderer.config.ts'
        },
        // AI painting style editor: its own window, a Vue app injected by its preload.
        { entry: 'src/preload/style_editor_preload.ts' },
        {
          entry: 'src/renderer/styleEditor/style_editor.ts',
          config: 'vite.renderer.config.ts'
        },
        { entry: 'src/auth/auth_preload.ts' },
        { entry: 'src/auth/auth_impl.ts' }
      ],
      // Usually renderer goes here but in our case we need the compiled JS
      // so we can inject it into GeoGuessr instead of running a vite dev server
      renderer: []
    })
  ]
}

export default config
