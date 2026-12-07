import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { api } from './api';
import { RepoCard, type Draft, type SavePayload } from './components/RepoCard';
import type { Repo, ReposResponse, Status, TagCount } from './types';

type Filter = Status | 'all';
type Sort = 'starred' | 'name' | 'stars';
type Action = 'save' | 'hide' | 'restore' | 'delete';
type ActionResult = { changes: Partial<Repo>; tags?: TagCount[] };

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'todo', label: 'Не разобрано' },
  { key: 'done', label: 'Готово' },
  { key: 'skipped', label: 'Скрыто' },
  { key: 'all', label: 'Все' },
];

const SHORTCUTS = [
  ['j / k', 'Следующий / предыдущий проект'],
  ['gg / G', 'Первый / последний проект'],
  ['i / t', 'Фокус на заметке / тегах'],
  ['o / w', 'Открыть GitHub / сайт'],
  ['/', 'Поиск'],
  ['⌘↵ / Ctrl+Enter', 'Сохранить заметку'],
  ['Esc', 'Закрыть подсказки или вернуться к карточке'],
  ['Tab / Shift+Tab', 'Перейти к следующему / предыдущему элементу'],
  ['?', 'Справка по клавишам'],
];

const EMPTY_REPOS: Repo[] = [];
const errorMessage = (error: unknown) => error instanceof Error ? error.message : String(error);

function matchesRepo(repo: Repo, filter: Filter, query: string) {
  const term = query.trim().toLowerCase();
  return (filter === 'all' || repo.status === filter) &&
    (!term || [repo.full_name, repo.about, repo.language, repo.note?.description, ...(repo.note?.tags ?? [])]
      .some((value) => value?.toLowerCase().includes(term)));
}

export default function App() {
  const [data, setData] = useState<ReposResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [operation, setOperation] = useState<{ name: string; type: Action } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [filter, setFilter] = useState<Filter>('todo');
  const [sort, setSort] = useState<Sort>('starred');
  const [query, setQuery] = useState('');
  const [active, setActive] = useState<string | null>(null);

  const feed = useRef<HTMLElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const help = useRef<HTMLDialogElement>(null);
  const activeName = useRef<string | null>(null);
  const scrollTarget = useRef<number | null>(null);
  const lock = useRef(false);
  const visibleRef = useRef<Repo[]>(EMPTY_REPOS);
  const pendingMove = useRef<{ name: string | null; focus: boolean } | null>(null);
  const lastView = useRef({ filter, sort, query });
  const lastG = useRef<number | null>(null);

  const load = useCallback(async (refresh = false) => {
    if (lock.current) return;
    lock.current = true;
    setLoading(true);
    setLoadError('');
    try {
      setData(await api.repos(refresh));
    } catch (error) {
      setLoadError(errorMessage(error));
    } finally {
      lock.current = false;
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const repos = data?.repos ?? EMPTY_REPOS;
  const visible = useMemo(() => {
    const list = repos.filter((repo) => matchesRepo(repo, filter, query));
    return list.sort((a, b) => {
      if (sort === 'name') return a.full_name.localeCompare(b.full_name);
      if (sort === 'stars') return b.stars - a.stars;
      return (b.starred_at ?? '').localeCompare(a.starred_at ?? '');
    });
  }, [repos, filter, query, sort]);

  const select = useCallback((name: string | null) => {
    if (activeName.current === name) return;
    activeName.current = name;
    setActive(name);
  }, []);

  const getSlide = useCallback((name: string | null) => {
    if (!name) return null;
    return feed.current?.querySelector<HTMLElement>(`[data-repo="${CSS.escape(name)}"]`) ?? null;
  }, []);

  const goTo = useCallback((name: string | null, focus: boolean, animate = false) => {
    const container = feed.current;
    const slide = getSlide(name);
    select(slide ? name : null);
    scrollTarget.current = null;
    if (!container) return;
    if (!slide) {
      container.scrollTop = 0;
      if (focus) container.focus({ preventScroll: true });
      return;
    }
    const offset = slide.getBoundingClientRect().top - container.getBoundingClientRect().top;
    const top = container.scrollTop + offset;
    if (animate && Math.abs(offset) > 1 && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      scrollTarget.current = top;
      container.scrollTo({ top, behavior: 'smooth' });
    } else {
      container.scrollTop = top;
    }
    if (focus) slide.querySelector<HTMLElement>('.repo-card')?.focus({ preventScroll: true });
  }, [getSlide, select]);

  useLayoutEffect(() => {
    visibleRef.current = visible;
    const previous = lastView.current;
    const changedView = filter !== previous.filter || sort !== previous.sort || query !== previous.query;
    lastView.current = { filter, sort, query };
    const move = pendingMove.current;
    pendingMove.current = null;

    if (move?.name && visible.some((repo) => repo.full_name === move.name)) {
      goTo(move.name, move.focus);
    } else if (changedView || !visible.some((repo) => repo.full_name === activeName.current)) {
      goTo(visible[0]?.full_name ?? null, move?.focus ?? false);
    }
  }, [visible, filter, sort, query, goTo]);

  const trackScroll = useCallback(() => {
    const container = feed.current;
    const list = visibleRef.current;
    if (!container || !list.length) return;
    // Быстрые j/k отсчитываются от цели прокрутки, пока карточки проезжают мимо.
    if (scrollTarget.current !== null && Math.abs(container.scrollTop - scrollTarget.current) > 1) return;
    scrollTarget.current = null;
    const bounds = container.getBoundingClientRect();
    const middle = bounds.top + bounds.height / 2;
    let low = 0;
    let high = list.length - 1;
    while (low < high) {
      const index = Math.floor((low + high) / 2);
      if (container.children[index].getBoundingClientRect().bottom <= middle) low = index + 1;
      else high = index;
    }
    select(list[low].full_name);
  }, [select]);

  const releaseScrollTarget = useCallback(() => {
    scrollTarget.current = null;
    trackScroll();
  }, [trackScroll]);

  useEffect(() => {
    const container = feed.current;
    container?.addEventListener('scrollend', releaseScrollTarget);
    return () => container?.removeEventListener('scrollend', releaseScrollTarget);
  }, [releaseScrollTarget]);

  const updateDraft = useCallback((name: string, value: Draft) => {
    setDrafts((previous) => ({ ...previous, [name]: value }));
  }, []);

  const runAction = useCallback(async (
    repo: Repo, type: Action, request: () => Promise<ActionResult>, submittedDraft?: Draft,
  ) => {
    if (lock.current) return;
    const name = repo.full_name;
    lock.current = true;
    setOperation({ name, type });
    setErrors((previous) => ({ ...previous, [name]: '' }));
    try {
      const result = await request();
      const list = visibleRef.current;
      const index = list.findIndex((item) => item.full_name === name);
      const view = lastView.current;
      const removed = index >= 0 && !matchesRepo({ ...list[index], ...result.changes }, view.filter, view.query);
      if (activeName.current === name && index >= 0 && (type === 'save' || removed)) {
        const next = list[index + 1] ?? list[index - 1];
        const focused = document.activeElement;
        pendingMove.current = {
          name: next?.full_name ?? null,
          focus: focused === document.body || Boolean(getSlide(name)?.contains(focused)),
        };
      }
      setData((previous) => previous && {
        ...previous,
        tags: result.tags ?? previous.tags,
        repos: previous.repos.map((item) => item.full_name === name ? { ...item, ...result.changes } : item),
      });
      if (type === 'save' || type === 'delete') {
        setDrafts((previous) => {
          if (previous[name] !== submittedDraft) return previous;
          const remaining = { ...previous };
          delete remaining[name];
          return remaining;
        });
      }
    } catch (error) {
      setErrors((previous) => ({ ...previous, [name]: errorMessage(error) }));
    } finally {
      lock.current = false;
      setOperation(null);
    }
  }, [getSlide]);

  const save = useCallback((repo: Repo, payload: SavePayload, draft?: Draft) => {
    void runAction(repo, 'save', async () => {
      const { file, tags } = await api.saveNote({ ...payload, full_name: repo.full_name, about: repo.about });
      return {
        tags,
        changes: { status: 'done', note: { ...payload, file, about: repo.about, added: repo.note?.added ?? '' } },
      };
    }, draft);
  }, [runAction]);

  const skip = useCallback((repo: Repo, skipped: boolean) => {
    void runAction(repo, skipped ? 'hide' : 'restore', async () => {
      await api.skip(repo.full_name, skipped);
      return { changes: { status: skipped ? 'skipped' : 'todo' } };
    });
  }, [runAction]);

  const deleteNote = useCallback((repo: Repo, draft?: Draft) => {
    if (lock.current || !repo.note || !window.confirm(`Удалить заметку ${repo.note.file}?`)) return;
    void runAction(repo, 'delete', async () => {
      const { tags } = await api.deleteNote(repo.full_name);
      return { tags, changes: { status: 'todo', note: null } };
    }, draft);
  }, [runAction]);

  const moveBy = useCallback((delta: number) => {
    const list = visibleRef.current;
    const current = list.findIndex((repo) => repo.full_name === activeName.current);
    const index = Math.max(0, Math.min(list.length - 1, current + delta));
    if (list[index] && index !== current) goTo(list[index].full_name, true, true);
  }, [goTo]);

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || help.current?.open || event.altKey) return;
      const target = event.target instanceof Element ? event.target : null;
      const targetSlide = target?.closest<HTMLElement>('[data-repo]');
      const currentSlide = getSlide(activeName.current);

      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        if (target?.closest('.topbar')) return;
        event.preventDefault();
        if (!event.repeat) (targetSlide ?? currentSlide)?.querySelector('form')?.requestSubmit();
        return;
      }
      if (event.ctrlKey || event.metaKey) return;
      if (event.key === 'Escape') {
        lastG.current = null;
        const slide = targetSlide ?? currentSlide;
        if (slide) {
          event.preventDefault();
          if (targetSlide && slide !== currentSlide) goTo(slide.dataset.repo ?? null, true);
          else slide.querySelector<HTMLElement>('.repo-card')?.focus({ preventScroll: true });
        }
        return;
      }
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;

      const code = event.code;
      if (code !== 'KeyG' || event.shiftKey) lastG.current = null;
      if (code === 'Slash' || event.key === '?') {
        event.preventDefault();
        if (event.shiftKey || event.key === '?') help.current?.showModal();
        else search.current?.focus();
        return;
      }
      if (event.shiftKey && code !== 'KeyG') return;
      switch (code) {
        case 'KeyJ':
        case 'KeyK':
          event.preventDefault();
          moveBy(code === 'KeyJ' ? 1 : -1);
          break;
        case 'KeyG': {
          event.preventDefault();
          if (event.repeat) break;
          const list = visibleRef.current;
          if (event.shiftKey) goTo(list.at(-1)?.full_name ?? null, true);
          else if (lastG.current !== null && event.timeStamp - lastG.current < 600) {
            lastG.current = null;
            goTo(list[0]?.full_name ?? null, true);
          } else lastG.current = event.timeStamp;
          break;
        }
        case 'KeyI':
        case 'KeyT':
          event.preventDefault();
          if (scrollTarget.current !== null) goTo(activeName.current, false);
          currentSlide?.querySelector<HTMLElement>(code === 'KeyI' ? '[data-description]' : '[data-tags]')?.focus();
          break;
        case 'KeyO':
        case 'KeyW':
          event.preventDefault();
          if (!event.repeat) currentSlide?.querySelector<HTMLElement>(code === 'KeyO' ? '[data-github]' : '[data-website]')?.click();
          break;
      }
    };

    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, [getSlide, goTo, moveBy]);

  const counts = useMemo(() => {
    const result = { todo: 0, done: 0, skipped: 0, all: repos.length };
    for (const repo of repos) result[repo.status] += 1;
    return result;
  }, [repos]);
  const activeIndex = visible.findIndex((repo) => repo.full_name === active);
  const busy = loading || operation !== null;

  return (
    <div className="app">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <span className="brand-icon" aria-hidden="true">✦</span>
            <div><strong>GitHub Stars Seeker</strong><span>GitHub → Obsidian</span></div>
          </div>
          <div className="sync">
            {data?.fetchedAt && <span className="sync-time">Синхр. {new Date(data.fetchedAt).toLocaleString('ru-RU', {
              dateStyle: 'short',
              timeStyle: 'short',
            })}</span>}
            <button type="button" className="ghost" onClick={() => void load(Boolean(data))} disabled={busy}>
              {loading ? 'Загрузка…' : 'Обновить'}
            </button>
            <button type="button" className="ghost help-button" aria-label="Горячие клавиши" onClick={() => help.current?.showModal()}>?</button>
          </div>
          <div className="filters" role="group" aria-label="Статус проектов">
            {FILTERS.map(({ key, label }) => (
              <button type="button" key={key} className="tab" aria-pressed={filter === key} onClick={() => setFilter(key)}>
                {label} <span>{counts[key]}</span>
              </button>
            ))}
          </div>
          <div className="search-row">
            <div className="search-box">
              <input ref={search} type="search" aria-label="Поиск проектов" placeholder="Поиск проектов" value={query} onChange={(event) => setQuery(event.target.value)} />
              <kbd>/</kbd>
            </div>
            <select aria-label="Сортировка" value={sort} onChange={(event) => setSort(event.target.value as Sort)}>
              <option value="starred">По дате звезды</option>
              <option value="name">По имени</option>
              <option value="stars">По звёздам</option>
            </select>
          </div>
        </div>
        {loadError && <p className="error load-error" role="alert">{loadError}</p>}
      </header>

      <main
        className="feed"
        ref={feed}
        onScroll={trackScroll}
        onWheel={releaseScrollTarget}
        onPointerDown={releaseScrollTarget}
        tabIndex={-1}
        aria-label="Лента проектов"
      >
        {data && visible.map((repo) => (
          <RepoCard
            key={repo.full_name}
            repo={repo}
            active={repo.full_name === active}
            draft={drafts[repo.full_name]}
            vaultTags={data.tags}
            vault={data.vault}
            busy={busy}
            saving={operation?.type === 'save' && operation.name === repo.full_name}
            error={errors[repo.full_name]}
            onFocus={select}
            onDraft={updateDraft}
            onSave={save}
            onSkip={skip}
            onDelete={deleteNote}
          />
        ))}
        {!visible.length && (
          <div className="placeholder" role="status">
            {loading ? 'Загружаю звёзды…' : !data ? 'Не удалось загрузить ленту' :
              query.trim() ? 'По запросу ничего не найдено' :
              filter === 'todo' ? 'Очередь разобрана' : 'В этом разделе пока нет проектов'}
          </div>
        )}
      </main>

      <footer className="feed-footer">
        <div className="feed-controls" role="group" aria-label="Навигация по ленте">
          <button type="button" className="ghost" aria-label="Предыдущий проект" disabled={activeIndex <= 0} onClick={() => moveBy(-1)}>↑ Предыдущий <kbd>k</kbd></button>
          <span className="position" aria-live="polite">{activeIndex + 1} из {visible.length}</span>
          <button type="button" className="ghost" aria-label="Следующий проект" disabled={activeIndex >= visible.length - 1} onClick={() => moveBy(1)}>↓ Следующий <kbd>j</kbd></button>
        </div>
      </footer>

      <dialog ref={help} className="help-dialog" aria-labelledby="help-title">
        <div className="help-header">
          <h2 id="help-title">Горячие клавиши</h2>
          <form method="dialog"><button className="ghost" aria-label="Закрыть справку">×</button></form>
        </div>
        <dl>{SHORTCUTS.map(([key, action]) => (
          <div key={key}><dt><kbd>{key}</kbd></dt><dd>{action}</dd></div>
        ))}</dl>
      </dialog>
    </div>
  );
}
