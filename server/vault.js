import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import matter from 'gray-matter';
import YAML from 'yaml';

const VAULT_DIR = process.env.VAULT_DIR;

export function vaultDir() {
  if (!VAULT_DIR) throw new Error('VAULT_DIR не задан в .env');
  return VAULT_DIR;
}

export async function assertVaultExists() {
  const dir = vaultDir();
  const stat = await fs.stat(dir).catch(() => null);
  if (!stat || !stat.isDirectory()) {
    throw new Error(`VAULT_DIR не существует или не папка: ${dir}`);
  }
}

/** github.com/Owner/Repo.git/ -> github.com/owner/repo */
export function normalizeLink(url) {
  if (!url || typeof url !== 'string') return '';
  return url
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/\.git$/, '')
    .replace(/\/+$/, '');
}

function sanitizeFileName(name) {
  return name.replace(/[/\\:*?"<>|]/g, '-').replace(/^\.+/, '').trim();
}

function asTagList(value) {
  if (!value) return [];
  if (Array.isArray(value)) return value.filter(Boolean).map(String);
  if (typeof value === 'string') return value.split(/[,\s]+/).filter(Boolean);
  return [];
}

function readNoteText(parsed) {
  const body = parsed.content.replace(/^(?:[ \t]*\r?\n)+|(?:\r?\n[ \t]*)+$/g, '');
  const legacy = typeof parsed.data.description === 'string' ? parsed.data.description.trim() : '';
  if (!legacy || body.trim() === legacy) return body;
  return body.trim() ? `${legacy}\n\n${body}` : legacy;
}

/**
 * Читает все .md заметки в папке.
 * Возвращает { notes, byLink, tags } — byLink это основной способ понять,
 * что репозиторий уже разобран (сопоставление по полю link, а не по имени файла).
 */
export async function scanVault() {
  const dir = vaultDir();
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const notes = [];
  const byLink = new Map();
  const tagCounts = new Map();

  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.md')) continue;

    const file = path.join(dir, entry.name);
    let parsed;
    try {
      parsed = matter(await fs.readFile(file, 'utf8'));
    } catch {
      continue; // битый frontmatter — просто пропускаем
    }

    const fm = parsed.data ?? {};
    const tags = asTagList(fm.tags);
    for (const tag of tags) {
      tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
    }

    const note = {
      file: entry.name,
      basename: entry.name.replace(/\.md$/, ''),
      link: typeof fm.link === 'string' ? fm.link : '',
      description: readNoteText(parsed),
      about: typeof fm.about === 'string' ? fm.about : '',
      homepage: typeof fm.homepage === 'string' ? fm.homepage : '',
      starred_at: fm.starred_at ? String(fm.starred_at) : '',
      added: fm.added ? String(fm.added) : '',
      tags,
    };
    notes.push(note);

    const key = normalizeLink(note.link);
    if (key) byLink.set(key, note);
  }

  const tags = [...tagCounts.entries()]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));

  return { notes, byLink, tags };
}

function today() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function dateOnly(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value).slice(0, 10);
  return d.toISOString().slice(0, 10);
}

async function resolveFilePath(repo, existingNote) {
  const dir = vaultDir();
  if (existingNote) return path.join(dir, existingNote.file);

  const preferred = path.join(dir, `${sanitizeFileName(repo.name)}.md`);
  const taken = await fs.stat(preferred).catch(() => null);
  if (!taken) return preferred;

  // Имя занято другой заметкой — уходим в owner-repo.md
  return path.join(dir, `${sanitizeFileName(`${repo.owner}-${repo.name}`)}.md`);
}

/**
 * Создаёт или обновляет заметку. link и tags идут первыми,
 * текст из редактора записывается после frontmatter.
 */
export async function writeNote(repo, input, existingNote) {
  // existingNote приходит из индекса, который умеет сопоставлять переименованные
  // репозитории; fallback на прямое совпадение по ссылке
  const existing = existingNote ?? (await scanVault()).byLink.get(normalizeLink(repo.html_url));
  const filePath = await resolveFilePath(repo, existing);

  let previousAdded = '';
  const raw = await fs.readFile(filePath, 'utf8').catch(() => null);
  if (raw !== null) {
    const parsed = matter(raw);
    const added = parsed.data?.added;
    previousAdded = added instanceof Date ? dateOnly(added) : String(added || '');
  }

  const data = {
    link: repo.html_url,
    tags: input.tags ?? [],
  };
  const about = (input.about ?? repo.about ?? '').trim();
  if (about) data.about = about;
  const homepage = (input.homepage ?? repo.homepage ?? '').trim();
  if (homepage) data.homepage = homepage;
  const starredAt = dateOnly(repo.starred_at);
  if (starredAt) data.starred_at = starredAt;
  data.added = previousAdded || today();

  const yaml = YAML.stringify(data, { lineWidth: 0 });
  const body = input.description ?? '';
  const content = `---\n${yaml}---\n\n${body}${body.endsWith('\n') ? '' : '\n'}`;

  // uuid в имени: два параллельных сохранения затирали бы общий tmp
  const tmp = `${filePath}.tmp-${process.pid}-${randomUUID()}`;
  try {
    await fs.writeFile(tmp, content, 'utf8');
    await fs.rename(tmp, filePath);
  } catch (err) {
    await fs.unlink(tmp).catch(() => {});
    throw err;
  }

  return { file: path.basename(filePath) };
}

export async function deleteNote(link, existingNote) {
  const note = existingNote ?? (await scanVault()).byLink.get(normalizeLink(link));
  if (!note) return { deleted: false };
  await fs.unlink(path.join(vaultDir(), note.file));
  return { deleted: true, file: note.file };
}
