import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { createHash, timingSafeEqual } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(process.env.DATA_DIR ?? path.join(here, '..', 'data'));
const PROJECTS_DIR = path.join(DATA_DIR, 'projects');
const PROFILES_FILE = path.join(DATA_DIR, 'profiles.json');
const STATIC_DIR = path.resolve(process.env.STATIC_DIR ?? path.join(here, '..', 'dist'));
const PORT = Number(process.env.PORT ?? 8080);
const HOST = process.env.HOST ?? '0.0.0.0';
const PASSWORD = process.env.APP_PASSWORD ?? '';

const defaults = JSON.parse(await readFile(path.join(here, '..', 'web', 'src', 'defaults.json'), 'utf8'));

await mkdir(PROJECTS_DIR, { recursive: true });

const app = Fastify({ logger: { level: process.env.LOG_LEVEL ?? 'info' }, bodyLimit: 5 * 1024 * 1024 });

// Optional HTTP Basic auth for when the app is reachable outside the LAN.
if (PASSWORD) {
  const expected = createHash('sha256').update(PASSWORD).digest();
  app.addHook('onRequest', async (req, reply) => {
    if (req.url === '/api/health') return;
    const header = req.headers.authorization ?? '';
    const [scheme, encoded] = header.split(' ');
    if (scheme === 'Basic' && encoded) {
      const decoded = Buffer.from(encoded, 'base64').toString('utf8');
      const given = decoded.slice(decoded.indexOf(':') + 1);
      const hash = createHash('sha256').update(given).digest();
      if (timingSafeEqual(hash, expected)) return;
    }
    reply.header('WWW-Authenticate', 'Basic realm="Jig Creator"').code(401).send('Password required');
  });
}

const ID_RE = /^[a-z0-9][a-z0-9-_]{0,79}$/i;
const projectFile = (id) => path.join(PROJECTS_DIR, `${id}.json`);

async function writeAtomic(file, data) {
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, data);
  await rename(tmp, file);
}

function validProject(body) {
  return body && typeof body === 'object' && body.version === 1 && typeof body.name === 'string' && Array.isArray(body.items) && body.settings && typeof body.settings === 'object';
}

function validProfiles(body) {
  return body && Array.isArray(body.lasers) && Array.isArray(body.printers) && Array.isArray(body.filaments) && body.lasers.length > 0 && body.printers.length > 0 && body.filaments.length > 0;
}

app.get('/api/health', async () => ({ ok: true }));

app.get('/api/profiles', async () => {
  try {
    const saved = JSON.parse(await readFile(PROFILES_FILE, 'utf8'));
    // Add built-in profiles from newer versions, unless the user deleted them.
    const hidden = new Set(saved.hidden ?? []);
    for (const kind of ['lasers', 'printers', 'filaments']) {
      const have = new Set((saved[kind] ?? []).map((p) => p.id));
      for (const p of defaults.profiles[kind]) if (!have.has(p.id) && !hidden.has(p.id)) (saved[kind] ??= []).push(p);
    }
    return saved;
  } catch {
    return defaults.profiles;
  }
});

app.put('/api/profiles', async (req, reply) => {
  if (!validProfiles(req.body)) return reply.code(400).send({ error: 'Profiles need lasers, printers and filaments.' });
  await writeAtomic(PROFILES_FILE, JSON.stringify(req.body, null, 2));
  return { ok: true };
});

app.get('/api/projects', async () => {
  const files = (await readdir(PROJECTS_DIR)).filter((f) => f.endsWith('.json'));
  const list = await Promise.all(
    files.map(async (f) => {
      const file = path.join(PROJECTS_DIR, f);
      try {
        const [raw, info] = await Promise.all([readFile(file, 'utf8'), stat(file)]);
        const body = JSON.parse(raw);
        return { id: f.slice(0, -5), name: body.name ?? f, template: body.template === true, updatedAt: info.mtime.toISOString() };
      } catch {
        return null;
      }
    }),
  );
  return list.filter(Boolean).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
});

app.get('/api/projects/:id', async (req, reply) => {
  const { id } = req.params;
  if (!ID_RE.test(id)) return reply.code(400).send({ error: 'Bad id' });
  try {
    return JSON.parse(await readFile(projectFile(id), 'utf8'));
  } catch {
    return reply.code(404).send({ error: 'Not found' });
  }
});

app.put('/api/projects/:id', async (req, reply) => {
  const { id } = req.params;
  if (!ID_RE.test(id)) return reply.code(400).send({ error: 'Bad id' });
  if (!validProject(req.body)) return reply.code(400).send({ error: 'Not a Jig Creator project' });
  await writeAtomic(projectFile(id), JSON.stringify(req.body, null, 2));
  return { id, name: req.body.name, template: req.body.template === true, updatedAt: new Date().toISOString() };
});

app.delete('/api/projects/:id', async (req, reply) => {
  const { id } = req.params;
  if (!ID_RE.test(id)) return reply.code(400).send({ error: 'Bad id' });
  await rm(projectFile(id), { force: true });
  return { ok: true };
});

await app.register(fastifyStatic, { root: STATIC_DIR, wildcard: false });
// Single-page app: anything that is not an API route or a file gets index.html.
app.setNotFoundHandler((req, reply) => {
  if (req.url.startsWith('/api/')) return reply.code(404).send({ error: 'Not found' });
  return reply.sendFile('index.html');
});

await app.listen({ port: PORT, host: HOST });
