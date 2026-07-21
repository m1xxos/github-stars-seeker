import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const API = 'https://api.github.com';
const run = promisify(execFile);

let ghTokenCache;

/** Токен берём из .env, иначе — из keyring через gh CLI, чтобы не держать его
 *  открытым текстом на диске. */
export async function resolveToken() {
  const fromEnv = process.env.GITHUB_TOKEN?.trim();
  if (fromEnv) return fromEnv;
  if (ghTokenCache !== undefined) return ghTokenCache;

  try {
    const { stdout } = await run('gh', ['auth', 'token']);
    ghTokenCache = stdout.trim() || null;
  } catch {
    ghTokenCache = null;
  }
  return ghTokenCache;
}

export async function tokenSource() {
  if (process.env.GITHUB_TOKEN?.trim()) return '.env';
  return (await resolveToken()) ? 'gh cli' : 'нет';
}

function nextPageUrl(linkHeader) {
  if (!linkHeader) return null;
  for (const part of linkHeader.split(',')) {
    const m = part.match(/<([^>]+)>;\s*rel="next"/);
    if (m) return m[1];
  }
  return null;
}

function normalize(entry) {
  // С Accept: application/vnd.github.star+json ответ выглядит как { starred_at, repo }
  const repo = entry.repo ?? entry;
  const starredAt = entry.starred_at ?? null;
  return {
    id: repo.id,
    full_name: repo.full_name,
    name: repo.name,
    owner: repo.owner?.login ?? repo.full_name.split('/')[0],
    avatar: repo.owner?.avatar_url ?? null,
    html_url: repo.html_url,
    about: repo.description || '',
    homepage: repo.homepage || '',
    language: repo.language || '',
    topics: repo.topics ?? [],
    stars: repo.stargazers_count ?? 0,
    archived: !!repo.archived,
    pushed_at: repo.pushed_at ?? null,
    starred_at: starredAt,
  };
}

/**
 * Отдаёт актуальный html_url для `owner/name`. GitHub держит редирект со старого
 * адреса, поэтому так ловятся переименования и переносы репозитория — без этого
 * заметка со старой ссылкой считалась бы неразобранной.
 * null — репозиторий удалён или приватный.
 */
export async function resolveRepoUrl(slug) {
  const token = await resolveToken();
  const res = await fetch(`${API}/repos/${slug}`, {
    headers: {
      Accept: 'application/vnd.github+json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'github-stars-seeker',
    },
  });
  if (!res.ok) return null;
  const repo = await res.json();
  return repo.html_url ?? null;
}

export async function fetchStarred() {
  const token = await resolveToken();
  if (!token) {
    throw new Error(
      'Нет токена: авторизуйся через `gh auth login` либо впиши GITHUB_TOKEN в .env (scope read:user)',
    );
  }

  const repos = [];
  let url = `${API}/user/starred?per_page=100`;

  while (url) {
    const res = await fetch(url, {
      headers: {
        Accept: 'application/vnd.github.star+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'github-stars-seeker',
      },
    });

    if (res.status === 401) {
      throw new Error('GitHub вернул 401 — токен протух, обнови его (`gh auth login`) или задай GITHUB_TOKEN в .env');
    }
    if (res.status === 403 && res.headers.get('x-ratelimit-remaining') === '0') {
      const reset = Number(res.headers.get('x-ratelimit-reset') || 0) * 1000;
      throw new Error(`Исчерпан лимит GitHub API, сбросится в ${new Date(reset).toLocaleTimeString('ru-RU')}`);
    }
    if (!res.ok) {
      throw new Error(`GitHub API ${res.status}: ${await res.text()}`);
    }

    const page = await res.json();
    for (const entry of page) repos.push(normalize(entry));

    url = nextPageUrl(res.headers.get('link'));
  }

  return repos;
}
