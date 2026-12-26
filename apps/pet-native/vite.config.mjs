import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'
import { resolve } from 'node:path'

export default defineConfig({
  base: './',
  publicDir: false,
  envDir: false,
  esbuild: { jsx: 'automatic' },
  plugins: [tailwindcss()],
  // Components outside this app must resolve to its React, including in a clean CI checkout.
  resolve: { dedupe: ['react', 'react-dom', 'react-router-dom', 'three', '@iconify/react', '@entropydrop/voxel-pet'] },
  build: {
    target: ['safari16', 'chrome111'],
    rollupOptions: { input: { editor: resolve('editor.html'), pet: resolve('pet.html') } },
  },
})
