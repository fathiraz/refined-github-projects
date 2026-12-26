/**
 * Chrome's content-script isolated world exposes `customElements` as a
 * present-but-null global (confirmed live: `typeof customElements === 'object'`,
 * `customElements === null`). It's a configurable getter-only accessor there,
 * so plain assignment (`globalThis.customElements = ...`) silently no-ops —
 * `Object.defineProperty` is required to actually replace it. Primer's
 * live-region a11y helper — pulled in transitively by ActionMenu/ActionList —
 * calls `customElements.get(...)` unconditionally at import time and crashes
 * content.js before it can render anything. Must be imported before any
 * `@primer/react` import.
 */
if (typeof customElements === 'undefined' || customElements === null) {
  Object.defineProperty(globalThis, 'customElements', {
    value: {
      get: () => undefined,
      define: () => {},
      upgrade: () => {},
      whenDefined: () => new Promise(() => {}),
    },
    configurable: true,
    writable: true,
  })
}
