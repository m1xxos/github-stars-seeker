import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { fetchStarred, resolveRepoUrl, tokenSource } from './github.js';
import { assertVaultExists, scanVault, writeNote, deleteNote, normalizeLink } from './vault.js';
import { readState, updateState } from './state.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT || 8787);

await assertVaultExists();

const app = express();
app.use(express.json({ limit: '1mb' }));

function fail(res, err) {
  console.error(err);
  res.status(500).json({ error: err.message ?? String(err) });
}

// Выгрузка 700+ звёзд идёт ~15 секунд; параллельные запросы (React в dev дёргает
// загрузку дважды) должны делить один запрос, а не тянуть всё по второму разу
let inFlightFetch = null;

async function loadRepos({ refresh }) {
  const state = await readState();

  if (!refresh && state.starsCache?.repos?.length) {
    return { cache: state.starsCache, skipped: new Set(state.skipped) };
  }

  inFlightFetch ??= (async () => {
    const repos = await fetchStarred();
    const cache = { fetchedAt: new Date().toISOString(), repos };
    await updateState((s) => ({ ...s, starsCache: cache }));
    return cache;
  })().finally(() => {
    inFlightFetch = null;
  });

  return { cache: await inFlightFetch, skipped: new Set(state.skipped) };
}

/** Мержит звёзды с содержимым vault — статус считается на каждом запросе,
 *  поэтому заметки, созданные руками в Obsidian, тоже подхватываются. */
function merge(repos, byLink, skipped) {
  return repos.map((repo) => {
    const note = byLink.get(normalizeLink(repo.html_url));
    return {
      ...repo,
      status: note ? 'done' : skipped.has(repo.full_name) ? 'skipped' : 'todo',
      note: note
        ? {
            file: note.file,
            description: note.description,
            tags: note.tags,
            about: note.about,
            homepage: note.homepage,
            added: note.added,
          }
        : null,
    };
  });
}

/**
 * Строит индекс «звезда → заметка».
 *
 * Заметка со старой ссылкой на переименованный репозиторий не совпадёт со звездой
 * напрямую (GitHub отдаёт актуальное имя), поэтому такие ссылки доразрешаются через
 * API — он держит редирект со старого адреса. Результат кэшируется в state.json,
 * так что API дёргается один раз на заметку.
 *
 * Общий для /api/repos и /api/notes: без этого сохранение переименованного репо
 * не нашло бы существующую заметку и создало дубль.
 */
async function indexVault(cacheRepos, { resolve = true } = {}) {
  const { byLink, tags, notes } = await scanVault();
  const starLinks = new Set(cacheRepos.map((r) => normalizeLink(r.html_url)));
  const unmatched = notes.filter((n) => n.link && !starLinks.has(normalizeLink(n.link)));

  const renames = { ...(await readState()).renames };
  let changed = false;

  for (const note of unmatched) {
    const key = normalizeLink(note.link);
    if (!(key in renames)) {
      if (!resolve) continue;
      const slug = note.link.replace(/^https?:\/\/github\.com\//i, '').replace(/\/+$/, '');
      renames[key] = await resolveRepoUrl(slug).catch(() => null);
      changed = true;
    }
    const current = renames[key];
    if (current && starLinks.has(normalizeLink(current))) {
      byLink.set(normalizeLink(current), note);
    }
  }

  if (changed) await updateState((s) => ({ ...s, renames: { ...s.renames, ...renames } }));

  // Настоящие сироты: не нашлись даже после разрешения переименований
  const orphans = unmatched.filter((n) => {
    const current = renames[normalizeLink(n.link)];
    return !current || !starLinks.has(normalizeLink(current));
  });

  return { byLink, tags, orphans };
}

app.get('/api/repos', async (req, res) => {
  try {
    const { cache, skipped } = await loadRepos({ refresh: req.query.refresh === '1' });
    const { byLink, tags, orphans } = await indexVault(cache.repos);
    const repos = merge(cache.repos, byLink, skipped);

    res.json({
      repos,
      tags,
      orphans: orphans.map((n) => ({ file: n.file, link: n.link })),
      fetchedAt: cache.fetchedAt,
      vault: {
        name: process.env.VAULT_NAME ?? '',
        relDir: process.env.VAULT_REL_DIR ?? '',
      },
    });
  } catch (err) {
    fail(res, err);
  }
});

app.get('/api/tags', async (_req, res) => {
  try {
    res.json({ tags: (await scanVault()).tags });
  } catch (err) {
    fail(res, err);
  }
});

app.post('/api/notes', async (req, res) => {
  try {
    const { full_name, description, tags, about, homepage } = req.body ?? {};
    if (!description || !String(description).trim()) {
      return res.status(400).json({ error: 'description обязателен' });
    }

    const state = await readState();
    const repo = state.starsCache?.repos?.find((r) => r.full_name === full_name);
    if (!repo) return res.status(404).json({ error: `Репозиторий ${full_name} не найден в кэше звёзд` });

    const { byLink } = await indexVault(state.starsCache?.repos ?? [], { resolve: false });
    const written = await writeNote(
      repo,
      {
        description: String(description).trim(),
        tags: Array.isArray(tags) ? tags : [],
        about,
        homepage,
      },
      byLink.get(normalizeLink(repo.html_url)),
    );

    // сохранение снимает пометку «скрыт»
    await updateState((s) =>
      s.skipped.includes(full_name)
        ? { ...s, skipped: s.skipped.filter((n) => n !== full_name) }
        : null,
    );

    res.json({ ok: true, ...written, tags: (await scanVault()).tags });
  } catch (err) {
    fail(res, err);
  }
});

app.delete('/api/notes', async (req, res) => {
  try {
    const { full_name } = req.body ?? {};
    const state = await readState();
    const repo = state.starsCache?.repos?.find((r) => r.full_name === full_name);
    if (!repo) return res.status(404).json({ error: `Репозиторий ${full_name} не найден` });
    const { byLink } = await indexVault(state.starsCache?.repos ?? [], { resolve: false });
    const result = await deleteNote(repo.html_url, byLink.get(normalizeLink(repo.html_url)));
    res.json({ ok: true, ...result, tags: (await scanVault()).tags });
  } catch (err) {
    fail(res, err);
  }
});

app.post('/api/skip', async (req, res) => {
  try {
    const { full_name, skipped } = req.body ?? {};
    const updated = await updateState((s) => {
      const set = new Set(s.skipped);
      if (skipped) set.add(full_name);
      else set.delete(full_name);
      return { ...s, skipped: [...set] };
    });
    res.json({ ok: true, skipped: updated.skipped });
  } catch (err) {
    fail(res, err);
  }
});

if (process.env.NODE_ENV === 'production') {
  app.use(express.static(path.join(root, 'dist')));
  app.get('*', (_req, res) => res.sendFile(path.join(root, 'dist', 'index.html')));
}

app.listen(PORT, () => {
  console.log(`stars-seeker api → http://localhost:${PORT}`);
  console.log(`vault → ${process.env.VAULT_DIR}`);
  tokenSource().then((src) => console.log(`токен → ${src}`));
});
