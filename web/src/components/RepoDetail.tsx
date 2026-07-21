import { useEffect, useRef, useState } from 'react';
import type { Repo, TagCount } from '../types';
import { TagInput } from './TagInput';

interface Props {
  repo: Repo;
  vaultTags: TagCount[];
  vault: { name: string; relDir: string };
  busy: boolean;
  onSave: (payload: { description: string; tags: string[]; homepage: string }) => void;
  onSkip: (skipped: boolean) => void;
  onDelete: () => void;
}

function yearsSince(iso: string | null) {
  if (!iso) return 0;
  return (Date.now() - new Date(iso).getTime()) / (365 * 24 * 3600 * 1000);
}

export function RepoDetail({ repo, vaultTags, vault, busy, onSave, onSkip, onDelete }: Props) {
  const [description, setDescription] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [homepage, setHomepage] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    setDescription(repo.note?.description ?? '');
    setTags(repo.note?.tags ?? []);
    setHomepage(repo.note?.homepage || repo.homepage || '');
    textareaRef.current?.focus();
  }, [repo.full_name]);

  const save = () => {
    if (!description.trim() || busy) return;
    onSave({ description: description.trim(), tags, homepage: homepage.trim() });
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      save();
    }
  };

  const stale = yearsSince(repo.pushed_at);
  const obsidianUrl =
    repo.note && vault.name
      ? `obsidian://open?vault=${encodeURIComponent(vault.name)}&file=${encodeURIComponent(
          `${vault.relDir}/${repo.note.file.replace(/\.md$/, '')}`,
        )}`
      : null;

  return (
    <div className="detail" onKeyDown={onKeyDown}>
      <header className="detail-head">
        <div>
          <h2>
            <span className="repo-owner">{repo.owner}/</span>
            {repo.name}
          </h2>
          <div className="detail-links">
            <a href={repo.html_url} target="_blank" rel="noreferrer">
              github ↗
            </a>
            {repo.homepage && (
              <a href={repo.homepage} target="_blank" rel="noreferrer">
                сайт ↗
              </a>
            )}
            {obsidianUrl && <a href={obsidianUrl}>заметка ↗</a>}
          </div>
        </div>
        {repo.status === 'done' && <span className="badge done">разобрано</span>}
        {repo.status === 'skipped' && <span className="badge muted">скрыто</span>}
      </header>

      <div className="badges">
        {repo.language && <span className="badge">{repo.language}</span>}
        <span className="badge">★ {repo.stars.toLocaleString('ru-RU')}</span>
        {repo.archived && <span className="badge warn">архив</span>}
        {!repo.archived && stale > 1.5 && (
          <span className="badge warn">нет коммитов {Math.floor(stale)} г.</span>
        )}
      </div>

      {repo.about && <p className="about">{repo.about}</p>}

      {repo.topics.length > 0 && (
        <div className="topics">
          {repo.topics.map((t) => (
            <span key={t}>{t}</span>
          ))}
        </div>
      )}

      <label className="field">
        <span className="label">Описание <em>своими словами</em></span>
        <textarea
          ref={textareaRef}
          rows={3}
          value={description}
          placeholder="зачем оно мне…"
          onChange={(e) => setDescription(e.target.value)}
        />
      </label>

      <div className="field">
        <span className="label">Теги</span>
        <TagInput value={tags} onChange={setTags} vaultTags={vaultTags} topics={repo.topics} />
      </div>

      <label className="field">
        <span className="label">Homepage <em>необязательно</em></span>
        <input value={homepage} onChange={(e) => setHomepage(e.target.value)} placeholder="https://…" />
      </label>

      <footer className="actions">
        <button className="primary" onClick={save} disabled={!description.trim() || busy}>
          {repo.status === 'done' ? 'Обновить заметку' : 'Сохранить в Obsidian'}
          <kbd>⌘↵</kbd>
        </button>
        {repo.status === 'done' ? (
          <button className="ghost danger" onClick={onDelete} disabled={busy}>
            Удалить заметку
          </button>
        ) : (
          <button className="ghost" onClick={() => onSkip(repo.status !== 'skipped')} disabled={busy}>
            {repo.status === 'skipped' ? 'Вернуть в очередь' : 'Скрыть'}
          </button>
        )}
      </footer>
    </div>
  );
}
