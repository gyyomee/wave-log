import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import waveLogOffline from './viteOfflining.js'

export default defineConfig(({mode})=>({
  base: '/wave-log/',
  plugins: [react(), waveLogOffline(), ...(mode==='offline-qa'?[{
    name:'local-offline-qa',
    transformIndexHtml:{order:'pre',handler:html=>html.replace('/src/main.jsx','/tests/browser/offlineLocal.jsx')},
  }]:[])],
}))
