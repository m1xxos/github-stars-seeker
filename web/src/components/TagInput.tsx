import { useEffect, useMemo, useRef, useState } from 'react';
import type { TagCount } from '../types';

interface Suggestion {
  tag: string;
  count: number;
  source: 'vault' | 'topic' | 'new';
}

interface Props {
  value: string[];
  onChange: (tags: string[]) => void;
  vaultTags: TagCount[];
  topics: string[];
}

const normalize = (raw: string) => raw.trim().toLowerCase().replace(/^#/, '').replace(/\s+/g, '-');

export function TagInput({ value, onChange, vaultTags, topics }: Props) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const suggestions = useMemo<Suggestion[]>(() => {
    const q = normalize(query);
    const chosen = new Set(value.map((t) => t.toLowerCase()));
    const out: Suggestion[] = [];
    const seen = new Set<string>();

    for (const { tag, count } of vaultTags) {
      const key = tag.toLowerCase();
      if (chosen.has(key) || (q && !key.includes(q))) continue;
      out.push({ tag, count, source: 'vault' });
      seen.add(key);
    }
    // Топики репозитория идут после тегов vault — они лишь подсказка
    for (const raw of topics) {
      const tag = normalize(raw);
      if (!tag || chosen.has(tag) || seen.has(tag) || (q && !tag.includes(q))) continue;
      out.push({ tag, count: 0, source: 'topic' });
      seen.add(tag);
    }

    const ranked = q
      ? out.sort(
          (a, b) =>
            Number(b.tag.toLowerCase().startsWith(q)) - Number(a.tag.toLowerCase().startsWith(q)),
        )
      : out;
    const limited = ranked.slice(0, 8);

    // «Создать» идёт последним, если есть совпадения: иначе быстрый Enter создавал бы
    // обрубок вроде `a` вместо готового `ai`
    if (q && !seen.has(q) && !chosen.has(q)) {
      const fresh: Suggestion = { tag: q, count: 0, source: 'new' };
      if (limited.length) limited.push(fresh);
      else limited.unshift(fresh);
    }
    return limited;
  }, [query, value, vaultTags, topics]);

  useEffect(() => setActive(0), [query]);

  useEffect(() => {
    listRef.current?.children[active]?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  /** exact=true — тег взят из подсказки, его регистр сохраняем как есть
   *  (в vault встречаются теги вроде `Homelab`, нельзя плодить дубль в нижнем регистре) */
  const add = (raw: string, exact = false) => {
    const tag = exact ? raw : normalize(raw);
    if (!tag || value.some((t) => t.toLowerCase() === tag.toLowerCase())) {
      setQuery('');
      return;
    }
    onChange([...value, tag]);
    setQuery('');
    setActive(0);
  };

  const remove = (tag: string) => onChange(value.filter((t) => t !== tag));

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setOpen(true);
      const delta = e.key === 'ArrowDown' ? 1 : -1;
      setActive((i) => (suggestions.length ? (i + delta + suggestions.length) % suggestions.length : 0));
      return;
    }
    if (e.key === 'Enter' || e.key === 'Tab') {
      const picked = open && suggestions[active];
      if (picked) {
        e.preventDefault();
        add(picked.tag, picked.source !== 'new');
      } else if (e.key === 'Enter' && query.trim()) {
        e.preventDefault();
        add(query);
      }
      return;
    }
    if (e.key === ',' || (e.key === ' ' && query.trim())) {
      e.preventDefault();
      add(query);
      return;
    }
    if (e.key === 'Escape') {
      setOpen(false);
      return;
    }
    if (e.key === 'Backspace' && !query && value.length) {
      remove(value[value.length - 1]);
    }
  };

  const chosenLower = new Set(value.map((t) => t.toLowerCase()));
  const quick = vaultTags.filter((t) => !chosenLower.has(t.tag.toLowerCase())).slice(0, 8);

  return (
    <div className="tag-input">
      <div className="tag-field" onClick={() => inputRef.current?.focus()}>
        {value.map((tag) => (
          <span className="chip" key={tag}>
            {tag}
            <button type="button" onClick={() => remove(tag)} aria-label={`Убрать ${tag}`}>
              ×
            </button>
          </span>
        ))}
        <input
          ref={inputRef}
          value={query}
          placeholder={value.length ? '' : 'тег и Enter…'}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => window.setTimeout(() => setOpen(false), 120)}
          onKeyDown={onKeyDown}
        />
      </div>

      {open && suggestions.length > 0 && (
        <ul className="suggestions" ref={listRef}>
          {suggestions.map((s, i) => (
            <li
              key={`${s.source}:${s.tag}`}
              className={i === active ? 'active' : ''}
              onMouseDown={(e) => {
                e.preventDefault();
                add(s.tag, s.source !== 'new');
              }}
              onMouseEnter={() => setActive(i)}
            >
              <span className="s-tag">
                {s.source === 'new' ? <span className="s-new">создать</span> : null}
                {s.tag}
              </span>
              <span className="s-meta">
                {s.source === 'vault' ? s.count : s.source === 'topic' ? 'topic' : ''}
              </span>
            </li>
          ))}
        </ul>
      )}

      {quick.length > 0 && (
        <div className="quick-tags">
          {quick.map((t) => (
            <button type="button" key={t.tag} onClick={() => add(t.tag, true)}>
              {t.tag}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
