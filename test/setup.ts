import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { fakeBrowser } from '@webext-core/fake-browser'

GlobalRegistrator.register()

// wxt/browser reads whichever global exists; give it both.
Object.assign(globalThis, { browser: fakeBrowser, chrome: fakeBrowser })
