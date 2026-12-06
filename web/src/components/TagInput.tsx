import { useEffect, useMemo, useRef, useState } from 'react';
import type { TagCount } from '../types';

interface Suggestion {
  tag: string;
  count: number;
  source: 'vault' | 'topic' | 'new';
}

interface Props {
  id: string;
  value: string[];
  query: string;
  onChange: (tags: string[], query: string) => void;
  vaultTags: TagCount[];
  topics: string[];
}

export const normalizeTag = (raw: string) => raw.trim().toLowerCase().replace(/^#/, '').replace(/\s+/g, '-');

export function TagInput({ id, value, query, onChange, vaultTags, topics }: Props) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const suggestions = useMemo<Suggestion[]>(() => {
    if (!open) return [];
    const q = normalizeTag(query);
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
      const tag = normalizeTag(raw);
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
  }, [open, query, value, vaultTags, topics]);

  const selected = Math.min(active, suggestions.length - 1);
  const expanded = open && suggestions.length > 0;
  const listId = `${id}-suggestions`;

  useEffect(() => {
    const list = listRef.current;
    const item = list?.children[selected] as HTMLElement | undefined;
    if (!list || !item) return;
    if (item.offsetTop < list.scrollTop) list.scrollTop = item.offsetTop;
    const bottom = item.offsetTop + item.offsetHeight;
    if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
  }, [selected]);

  const add = (raw: string, exact = false) => {
    const normalized = normalizeTag(raw);
    const tag = exact ? raw : vaultTags.find((entry) => entry.tag.toLowerCase() === normalized)?.tag ?? normalized;
    const exists = value.some((entry) => entry.toLowerCase() === tag.toLowerCase());
    onChange(tag && !exists ? [...value, tag] : value, '');
    setActive(0);
  };

  const remove = (tag: string) => {
    onChange(value.filter((entry) => entry !== tag), query);
    inputRef.current?.focus();
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.metaKey || event.ctrlKey || event.altKey) return;

    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setOpen(true);
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      setActive(suggestions.length ? (selected + delta + suggestions.length) % suggestions.length : 0);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const picked = suggestions[selected];
      if (picked) add(picked.tag, picked.source !== 'new');
      else if (query.trim()) add(query);
    } else if (event.key === ',' || (event.key === ' ' && query.trim())) {
      event.preventDefault();
      add(query);
    } else if (event.key === 'Escape' && expanded) {
      event.stopPropagation();
      setOpen(false);
    } else if (event.key === 'Backspace' && !query && value.length) {
      event.preventDefault();
      remove(value[value.length - 1]);
    }
  };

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
          id={id}
          data-tags
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={expanded}
          aria-controls={expanded ? listId : undefined}
          aria-activedescendant={expanded ? `${listId}-${selected}` : undefined}
          autoComplete="off"
          value={query}
          placeholder={value.length ? '' : 'Добавить тег…'}
          onChange={(e) => {
            onChange(value, e.target.value);
            setActive(0);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={onKeyDown}
        />
      </div>

      {expanded && (
        <ul className="suggestions" id={listId} role="listbox" aria-label="Подсказки тегов" ref={listRef}>
          {suggestions.map((s, i) => (
            <li
              key={`${s.source}:${s.tag}`}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === selected}
              className={i === selected ? 'active' : ''}
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => add(s.tag, s.source !== 'new')}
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
    </div>
  );
}
