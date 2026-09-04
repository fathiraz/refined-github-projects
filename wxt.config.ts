import { defineConfig } from 'wxt'

export default defineConfig({
  srcDir: 'src',
  entrypointsDir: 'entries',
  outDir: 'dist',
  publicDir: 'static',
  modules: ['@wxt-dev/module-react'],
  imports: false,
  manifest: ({ browser }) => ({
    name: 'Refined GitHub Projects',
    description:
      'GitHub Projects, but the way it should work. Bulk edit, close, delete, and deep duplicate items — all from the table.',
    permissions: ['storage'],
    host_permissions: ['https://api.github.com/*', 'https://github.com/*'],
    action: { default_popup: 'popup.html' },
    ...(browser === 'firefox'
      ? {
          browser_specific_settings: {
            gecko: {
              id: 'refined-github-projects@example.com',
              data_collection_permissions: { required: ['none'] },
            },
          },
        }
      : {}),
  }),
})
