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
    action: {
      default_popup: 'popup.html',
      default_icon: {
        '16': 'icon/16.png',
        '32': 'icon/32.png',
        '48': 'icon/48.png',
        '96': 'icon/96.png',
        '128': 'icon/128.png',
      },
    },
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
