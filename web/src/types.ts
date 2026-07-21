export type Status = 'todo' | 'done' | 'skipped';

export interface Note {
  file: string;
  description: string;
  tags: string[];
  about: string;
  homepage: string;
  added: string;
}

export interface Repo {
  id: number;
  full_name: string;
  name: string;
  owner: string;
  avatar: string | null;
  html_url: string;
  about: string;
  homepage: string;
  language: string;
  topics: string[];
  stars: number;
  archived: boolean;
  pushed_at: string | null;
  starred_at: string | null;
  status: Status;
  note: Note | null;
}

export interface TagCount {
  tag: string;
  count: number;
}

export interface ReposResponse {
  repos: Repo[];
  tags: TagCount[];
  orphans: { file: string; link: string }[];
  fetchedAt: string;
  vault: { name: string; relDir: string };
}
