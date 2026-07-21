import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
const file = path.join(dir, 'state.json');

const EMPTY = { starsCache: null, skipped: [], renames: {} };

export async function readState() {
  try {
    const parsed = JSON.parse(await fs.readFile(file, 'utf8'));
    return { ...EMPTY, ...parsed, skipped: parsed.skipped ?? [], renames: parsed.renames ?? {} };
  } catch {
    return { ...EMPTY };
  }
}

async function write(state) {
  await fs.mkdir(dir, { recursive: true });
  // Имя временного файла должно быть уникальным: одного pid мало, параллельные
  // запросы в одном процессе затирали tmp друг друга и второй rename падал с ENOENT
  const tmp = `${file}.tmp-${process.pid}-${randomUUID()}`;
  try {
    await fs.writeFile(tmp, JSON.stringify(state, null, 2), 'utf8');
    await fs.rename(tmp, file);
  } catch (err) {
    await fs.unlink(tmp).catch(() => {});
    throw err;
  }
}

// Очередь: read-modify-write состояния должен быть атомарным, иначе параллельные
// запросы читают одно и то же и последний затирает чужие изменения
let queue = Promise.resolve();

/** Атомарно обновляет состояние: fn получает свежий снимок и возвращает новый. */
export function updateState(fn) {
  const next = queue.then(async () => {
    const state = await readState();
    const updated = await fn(state);
    if (updated) await write(updated);
    return updated ?? state;
  });
  queue = next.catch(() => {});
  return next;
}

export const writeState = (state) => updateState(() => state);
