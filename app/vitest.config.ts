import { defineConfig, mergeConfig } from 'vitest/config'
import viteConfig from './vite.config'

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      coverage: {
        provider: 'v8',
        reporter: ['text', 'html'],
        include: ['src/utils/**/*.ts', 'src/composables/**/*.ts'],
        exclude: ['**/__tests__/**', '**/*.spec.ts'],
      },
    },
  }),
)
