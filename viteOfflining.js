import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {Script} from 'node:vm'

export default function waveLogOffline() {
  return {
    name: 'wave-log-offline',
    apply: 'build',
    generateBundle(_options, bundle) {
      const worker = readFileSync(new URL('./src/offline/worker.js', import.meta.url), 'utf8')
      const files = ['index.html','manifest.webmanifest','wave-log-icon.svg', ...Object.values(bundle)
        .filter(file => file.fileName.startsWith('assets/') && /\.(js|css|woff2?|svg|png)$/.test(file.fileName))
        .filter(file => !/^(assets\/)SpotMapPicker-/.test(file.fileName))
        .map(file => file.fileName)].sort()
      const version = createHash('sha256').update(worker).update(JSON.stringify(files))
        .update(readFileSync(new URL('./index.html', import.meta.url)))
        .update(readFileSync(new URL('./public/manifest.webmanifest', import.meta.url)))
        .update(readFileSync(new URL('./public/wave-log-icon.svg', import.meta.url))).digest('hex').slice(0,16)
      const source=worker.replace('__SHELL_VERSION__',version).replace('__SHELL_FILES__',JSON.stringify(files))
      new Script(source,{filename:'sw.js'})
      this.emitFile({type:'asset',fileName:'sw.js',source})
    },
  }
}
