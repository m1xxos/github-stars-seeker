import { memo, useId } from 'react';
import type { Repo, ReposResponse, TagCount } from '../types';
import { TagInput, normalizeTag } from './TagInput';

export interface Draft {
  description: string;
  tags: string[];
  tagQuery: string;
  homepage: string;
}

function initialDraft(repo: Repo): Draft {
  return {
    description: repo.note?.description ?? '',
    tags: repo.note?.tags ?? [],
    tagQuery: '',
    homepage: repo.note?.homepage || repo.homepage,
  };
}

export type SavePayload = Omit<Draft, 'tagQuery'>;

interface Props {
  repo: Repo;
  active: boolean;
  draft?: Draft;
  vaultTags: TagCount[];
  vault: ReposResponse['vault'];
  busy: boolean;
  saving: boolean;
  error?: string;
  onFocus: (name: string) => void;
  onDraft: (name: string, draft: Draft) => void;
  onSave: (repo: Repo, payload: SavePayload, draft?: Draft) => void;
  onSkip: (repo: Repo, skipped: boolean) => void;
  onDelete: (repo: Repo, draft?: Draft) => void;
}

function safeWebsite(url: string) {
  const value = url.trim();
  if (!value) return null;
  try {
    const address = new URL(value.startsWith('//') ? `https:${value}` : value);
    return address.protocol === 'https:' || address.protocol === 'http:' ? address.href : null;
  } catch {
    return /^[\w-]+(?:\.[\w-]+)+(?:[/:?#]|$)/.test(value) ? `https://${value}` : null;
  }
}

export const RepoCard = memo(function RepoCard({
  repo, active, draft: storedDraft, vaultTags, vault, busy, saving, error, onFocus, onDraft, onSave, onSkip, onDelete,
}: Props) {
  const draft = storedDraft ?? initialDraft(repo);
  const updateDraft = (value: Draft) => onDraft(repo.full_name, value);
  const titleId = useId();
  const tagId = useId();
  const homepage = safeWebsite(repo.note?.homepage || repo.homepage);
  const notePath = [vault.relDir, repo.note?.file.replace(/\.md$/, '')].filter(Boolean).join('/');
  const obsidian = repo.note && vault.name
    ? `obsidian://open?vault=${encodeURIComponent(vault.name)}&file=${encodeURIComponent(notePath)}`
    : null;
  const years = repo.pushed_at ? (Date.now() - Date.parse(repo.pushed_at)) / (365 * 86400000) : 0;

  const save = (event: React.FormEvent) => {
    event.preventDefault();
    const description = draft.description.trim();
    if (busy || !description) return;
    const pending = normalizeTag(draft.tagQuery);
    const existing = vaultTags.find(({ tag }) => tag.toLowerCase() === pending);
    const tags = pending && !draft.tags.some((tag) => tag.toLowerCase() === pending)
      ? [...draft.tags, existing?.tag ?? pending]
      : draft.tags;
    onSave(repo, { description, tags, homepage: draft.homepage.trim() }, storedDraft);
  };

  return (
    <section className="slide" data-repo={repo.full_name} onFocusCapture={() => onFocus(repo.full_name)}>
      <article className="repo-card" aria-labelledby={titleId} tabIndex={active ? 0 : -1}>
        <header className="card-header">
          {repo.avatar ? <img className="avatar" src={repo.avatar} alt="" width="42" height="42" loading="lazy" /> : (
            <span className="avatar avatar-placeholder" aria-hidden="true">{repo.owner.slice(0, 1)}</span>
          )}
          <div className="repo-identity">
            <p className="repo-owner">{repo.owner}</p>
            <h1 id={titleId}>{repo.name}</h1>
          </div>
          {repo.status === 'done' && <span className="status done">Разобрано</span>}
          {repo.status === 'skipped' && <span className="status">Скрыто</span>}
        </header>

        <div className="repo-meta">
          <span aria-label={`Звёзд: ${repo.stars}`}>★ {repo.stars.toLocaleString('ru-RU')}</span>
          {repo.language && <span>{repo.language}</span>}
          {repo.starred_at && (
            <time dateTime={repo.starred_at}>
              {new Date(repo.starred_at).toLocaleDateString('ru-RU', { dateStyle: 'medium' })}
            </time>
          )}
          {repo.archived && <span className="status warn">Архив</span>}
          {!repo.archived && years > 1.5 && <span className="status warn">Нет коммитов {Math.floor(years)} г.</span>}
        </div>

        {repo.about && <p className="about">{repo.about}</p>}
        {repo.topics.length > 0 && (
          <ul className="topics" aria-label="Темы на GitHub">
            {repo.topics.map((topic) => <li key={topic}>{topic}</li>)}
          </ul>
        )}

        <nav className="repo-links" aria-label="Ссылки проекта">
          <a data-github href={repo.html_url} target="_blank" rel="noreferrer">GitHub ↗</a>
          {homepage && <a data-website href={homepage} target="_blank" rel="noreferrer">Сайт ↗</a>}
          {obsidian && <a href={obsidian}>Заметка в Obsidian ↗</a>}
        </nav>

        <form className="editor" onSubmit={save} aria-label="Заметка">
          <label className="field">
            <span className="label">Моя заметка</span>
            <textarea
              data-description
              rows={3}
              value={draft.description}
              placeholder="Чем полезен этот проект?"
              onChange={(event) => updateDraft({ ...draft, description: event.target.value })}
            />
          </label>

          <div className="field">
            <label className="label" htmlFor={tagId}>Теги</label>
            <TagInput
              id={tagId}
              value={draft.tags}
              query={draft.tagQuery}
              onChange={(tags, tagQuery) => updateDraft({ ...draft, tags, tagQuery })}
              vaultTags={vaultTags}
              topics={repo.topics}
            />
          </div>

          <label className="field">
            <span className="label">Homepage <span className="muted">· необязательно</span></span>
            <input
              value={draft.homepage}
              placeholder="https://…"
              onChange={(event) => updateDraft({ ...draft, homepage: event.target.value })}
            />
          </label>

          {error && <p className="error" role="alert">{error}</p>}

          <footer className="actions">
            <button type="submit" className="primary" disabled={!draft.description.trim() || busy}>
              {saving ? 'Сохранение…' : repo.status === 'done' ? 'Обновить заметку' : 'Сохранить в Obsidian'}
              <kbd>{/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ ↵' : 'Ctrl ↵'}</kbd>
            </button>
            {repo.status === 'done' ? (
              <button type="button" className="ghost danger" onClick={() => onDelete(repo, storedDraft)} disabled={busy}>Удалить заметку</button>
            ) : (
              <button type="button" className="ghost" onClick={() => onSkip(repo, repo.status !== 'skipped')} disabled={busy}>
                {repo.status === 'skipped' ? 'Вернуть в очередь' : 'Скрыть'}
              </button>
            )}
          </footer>
        </form>
      </article>
    </section>
  );
});
