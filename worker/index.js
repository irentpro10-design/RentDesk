// The same sign-in code as functions/api/session.js, for a site deployed as a Worker.
import { onRequestPost, onRequestPut, onRequestDelete } from '../functions/api/session.js';

const routes = { POST: onRequestPost, PUT: onRequestPut, DELETE: onRequestDelete };

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname !== '/api/session') return env.ASSETS.fetch(request);
    const run = routes[request.method];
    return run ? run({ request }) : new Response(null, { status: 405, headers: { Allow: 'POST, PUT, DELETE' } });
  }
};
