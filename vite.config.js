// `npm run room` runs the room server beside the game while developing.
export default { server: { proxy: { '/room/': { target: 'ws://127.0.0.1:8787', ws: true }, '/api/': { target: 'http://127.0.0.1:8787' } } } };
