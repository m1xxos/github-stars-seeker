import type { ReposResponse, TagCount } from './types';

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `HTTP ${res.status}`);
  return data as T;
}

export const api = {
  repos: (refresh = false) => request<ReposResponse>(`/api/repos${refresh ? '?refresh=1' : ''}`),

  saveNote: (payload: {
    full_name: string;
    description: string;
    tags: string[];
    about: string;
    homepage: string;
  }) =>
    request<{ file: string; tags: TagCount[] }>('/api/notes', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteNote: (full_name: string) =>
    request<{ tags: TagCount[] }>('/api/notes', {
      method: 'DELETE',
      body: JSON.stringify({ full_name }),
    }),

  skip: (full_name: string, skipped: boolean) =>
    request<{ ok: true }>('/api/skip', {
      method: 'POST',
      body: JSON.stringify({ full_name, skipped }),
    }),
};
