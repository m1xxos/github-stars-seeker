import { useEffect, useMemo, useState } from 'react';
import { api } from './api';
import type { Repo, ReposResponse, Status, TagCount } from './types';
import { RepoList } from './components/RepoList';
import { RepoDetail } from './components/RepoDetail';

type Filter = Status | 'all';
type Sort = 'starred' | 'name' | 'stars';

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'todo', label: 'Не разобрано' },
  { key: 'done', label: 'Готово' },
  { key: 'skipped', label: 'Скрыто' },
  { key: 'all', label: 'Все' },
];

export default function App() {
  const [data, setData] = useState<ReposResponse | null>(null);
  const [tags, setTags] = useState<TagCount[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<Filter>('todo');
  const [sort, setSort] = useState<Sort>('starred');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | null>(null);

  const load = async (refresh = false) => {
    setLoading(true);
    setError('');
    try {
      const res = await api.repos(refresh);
      setData(res);
      setTags(res.tags);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const repos = data?.repos ?? [];

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = repos.filter((r) => {
      if (filter !== 'all' && r.status !== filter) return false;
      if (!q) return true;
      return (
        r.full_name.toLowerCase().includes(q) ||
        r.about.toLowerCase().includes(q) ||
        r.language.toLowerCase().includes(q) ||
        (r.note?.description ?? '').toLowerCase().includes(q) ||
        (r.note?.tags ?? []).some((t) => t.includes(q))
      );
    });

    return list.sort((a, b) => {
      if (sort === 'name') return a.full_name.localeCompare(b.full_name);
      if (sort === 'stars') return b.stars - a.stars;
      return (b.starred_at ?? '').localeCompare(a.starred_at ?? '');
    });
  }, [repos, filter, query, sort]);

  // Держим выбранным что-то из видимого списка
  useEffect(() => {
    if (!visible.length) {
      setSelected(null);
      return;
    }
    if (!selected || !visible.some((r) => r.full_name === selected)) {
      setSelected(visible[0].full_name);
    }
  }, [visible, selected]);

  const current = repos.find((r) => r.full_name === selected) ?? null;

  /** После действия переходим к следующему в текущем списке — главный сценарий
   *  это разбирать пачками, не возвращаясь мышкой к списку. */
  const advance = (fullName: string) => {
    const i = visible.findIndex((r) => r.full_name === fullName);
    const next = visible[i + 1] ?? visible[i - 1] ?? null;
    setSelected(next ? next.full_name : null);
  };

  const patch = (fullName: string, changes: Partial<Repo>) => {
    setData((prev) =>
      prev
        ? { ...prev, repos: prev.repos.map((r) => (r.full_name === fullName ? { ...r, ...changes } : r)) }
        : prev,
    );
  };

  const handleSave = async (payload: { description: string; tags: string[]; homepage: string }) => {
    if (!current) return;
    const target = current.full_name;
    setBusy(true);
    setError('');
    try {
      const res = await api.saveNote({ ...payload, full_name: target, about: current.about });
      setTags(res.tags);
      patch(target, {
        status: 'done',
        note: {
          file: res.file,
          description: payload.description,
          tags: payload.tags,
          about: current.about,
          homepage: payload.homepage,
          added: '',
        },
      });
      if (filter === 'todo' || filter === 'skipped') advance(target);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleSkip = async (skipped: boolean) => {
    if (!current) return;
    const target = current.full_name;
    setBusy(true);
    try {
      await api.skip(target, skipped);
      patch(target, { status: skipped ? 'skipped' : 'todo' });
      if ((filter === 'todo' && skipped) || (filter === 'skipped' && !skipped)) advance(target);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!current || !window.confirm(`Удалить заметку ${current.note?.file}?`)) return;
    const target = current.full_name;
    setBusy(true);
    try {
      const res = await api.deleteNote(target);
      setTags(res.tags);
      patch(target, { status: 'todo', note: null });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const done = repos.filter((r) => r.status === 'done').length;
  const skipped = repos.filter((r) => r.status === 'skipped').length;
  const total = repos.length;
  const percent = total ? Math.round(((done + skipped) / total) * 100) : 0;

  const counts: Record<Filter, number> = {
    todo: total - done - skipped,
    done,
    skipped,
    all: total,
  };

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <strong>GitHub Stars</strong>
          <span>→ Obsidian</span>
        </div>

        <div className="progress-block">
          <div className="progress-text">
            Разобрано <b>{done}</b> из <b>{total}</b>
            {skipped > 0 && <span className="dim"> · скрыто {skipped}</span>}
          </div>
          <div className="progress-bar">
            <i style={{ width: `${percent}%` }} />
          </div>
        </div>

        <div className="topbar-right">
          {data?.fetchedAt && (
            <span className="dim">
              синхр. {new Date(data.fetchedAt).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' })}
            </span>
          )}
          <button className="ghost" onClick={() => void load(true)} disabled={loading}>
            {loading ? 'Загрузка…' : 'Обновить'}
          </button>
        </div>
      </header>

      {error && <div className="error">{error}</div>}

      <main className="columns">
        <aside className="sidebar">
          <div className="filters">
            {FILTERS.map((f) => (
              <button
                key={f.key}
                className={filter === f.key ? 'tab active' : 'tab'}
                onClick={() => setFilter(f.key)}
              >
                {f.label}
                <span className="tab-count">{counts[f.key]}</span>
              </button>
            ))}
          </div>

          <div className="search-row">
            <input
              className="search"
              value={query}
              placeholder="Поиск"
              onChange={(e) => setQuery(e.target.value)}
            />
            <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
              <option value="starred">по дате звезды</option>
              <option value="name">по имени</option>
              <option value="stars">по звёздам</option>
            </select>
          </div>

          <RepoList repos={visible} selected={selected} onSelect={setSelected} />
        </aside>

        <section className="content">
          {loading && !data ? (
            <div className="placeholder">Загружаю звёзды…</div>
          ) : current ? (
            <RepoDetail
              key={current.full_name}
              repo={current}
              vaultTags={tags}
              vault={data?.vault ?? { name: '', relDir: '' }}
              busy={busy}
              onSave={handleSave}
              onSkip={handleSkip}
              onDelete={handleDelete}
            />
          ) : (
            <div className="placeholder">
              {filter === 'todo' ? 'Всё разобрано 🎉' : 'Выбери репозиторий слева'}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
