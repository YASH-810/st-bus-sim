// `npm run room` runs the room server beside the game while developing.
// On a phone the first page is only a frame (see index.html), so the game's own files must come after the script that decides it.
const late = { name: 'late', transformIndexHtml: { order: 'post', handler(html) {
  const tags = [], rest = html.replace(/<(script type="module"|link rel="(stylesheet|modulepreload)") crossorigin[^>]*>(<\/script>)?/g, t => { tags.push(t); return ''; });
  if (!rest.includes('<!--app-->')) throw new Error('index.html has lost its <!--app--> mark'); return rest.replace('<!--app-->', () => tags.join('\n'));
} } };
export default { plugins: [late], server: { proxy: { '/room/': { target: 'ws://127.0.0.1:8787', ws: true }, '/api/': { target: 'http://127.0.0.1:8787' } } } };
