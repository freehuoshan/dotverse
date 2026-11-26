// Playwright runs in Node; browser storage is provided by Chromium, not Node globals.
Reflect.deleteProperty(globalThis, 'localStorage');
Reflect.deleteProperty(globalThis, 'sessionStorage');
