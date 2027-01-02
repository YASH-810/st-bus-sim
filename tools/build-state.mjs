// Builds public/state: the map of all Maharashtra behind the route choice.
// node tools/build-state.mjs [data | relief]   data = state.json, relief = relief.webp, nothing = both
const only = process.argv[2];
if (only !== 'relief') await (await import('./state-data.mjs')).default();
if (only !== 'data') await (await import('./state-relief.mjs')).default();
