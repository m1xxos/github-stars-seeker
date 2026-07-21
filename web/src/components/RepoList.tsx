import { useEffect, useRef } from 'react';
import type { Repo } from '../types';

interface Props {
  repos: Repo[];
  selected: string | null;
  onSelect: (fullName: string) => void;
}

function ago(iso: string | null) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: '2-digit' });
}

function compact(n: number) {
  if (n >= 1000) return `${(n / 1000).toFixed(n >= 10000 ? 0 : 1).replace('.0', '')}k`;
  return String(n);
}

export function RepoList({ repos, selected, onSelect }: Props) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    ref.current?.querySelector('.repo-item.selected')?.scrollIntoView({ block: 'nearest' });
  }, [selected]);

  if (!repos.length) {
    return <div className="list empty-list">Ничего не найдено</div>;
  }

  return (
    <div className="list" ref={ref}>
      {repos.map((repo) => (
        <button
          key={repo.full_name}
          className={`repo-item ${repo.status} ${repo.full_name === selected ? 'selected' : ''}`}
          onClick={() => onSelect(repo.full_name)}
        >
          <div className="repo-title">
            <span className="repo-owner">{repo.owner}/</span>
            <span className="repo-name">{repo.name}</span>
          </div>
          {repo.about && <div className="repo-about">{repo.about}</div>}
          <div className="repo-meta">
            {repo.language && <span>{repo.language}</span>}
            <span>★ {compact(repo.stars)}</span>
            {repo.starred_at && <span>{ago(repo.starred_at)}</span>}
            {repo.status === 'done' && repo.note?.tags.length ? (
              <span className="meta-tags">#{repo.note.tags.join(' #')}</span>
            ) : null}
          </div>
        </button>
      ))}
    </div>
  );
}
