import type { Frontmatter, FrontmatterPatch } from './frontmatter';

export interface Item {
  /** repo-relative path, e.g. tasks/plan-workshop.md */
  path: string;
  /** frontmatter `type`, or a guess from the folder when missing */
  type: string;
  fm: Frontmatter;
  body: string;
  /** git blob sha of the file, as the contents API expects it */
  sha: string;
  /** frontmatter parse error, if any */
  error?: string;
}

export interface Snapshot {
  repo: string;
  ref: string;
  /** commit sha the snapshot was read from */
  sha: string;
  /** the copy kept by the app, not yet compared with GitHub */
  saved?: boolean;
  /** how many changes made in the app have not reached GitHub yet */
  waiting?: number;
  /** why GitHub refuses one of them, when it is not the connection */
  stuck?: string;
  /** files where two versions of a passage were kept since the last time */
  both?: string[];
  fetchedAt: string;
  items: Item[];
  /** knowledge/*.json by base name (related, themes, graph, papers…) */
  knowledge: Record<string, unknown>;
  config: Record<string, unknown>;
}

export interface WriteRequest {
  path: string;
  fm?: FrontmatterPatch;
  body?: string;
  /** blob sha the client last saw */
  sha: string;
  message: string;
  /** branch the page's snapshot came from (write guard) */
  ref?: string;
}

export interface CreateRequest {
  path: string;
  fm: Frontmatter;
  body?: string;
  message: string;
  ref?: string;
}

/**
 * One change of a multi-file commit. Either `content` (full text, null =
 * delete) or a patch (`fm` and/or `body`) applied to the current file.
 * `sha` = blob sha the client expects; for a new file (content set, no sha)
 * the path must not exist yet. `picture` is a new photo, a JPEG in base64.
 */
export interface Change {
  path: string;
  picture?: string;
  content?: string | null;
  fm?: FrontmatterPatch;
  body?: string;
  sha?: string;
}

export interface CommitRequest {
  changes: Change[];
  message: string;
  ref?: string;
}

export interface FileResult {
  path: string;
  /** new blob sha, null when deleted */
  sha: string | null;
  fm?: Frontmatter;
  body?: string;
}

export interface WriteResponse {
  commit: string;
  files: FileResult[];
  /** files that had also changed elsewhere: both changes are in them. `both`: two versions of a passage follow each other */
  merged?: Array<{ path: string; both: boolean }>;
  /** kept by the app until it reaches GitHub */
  waiting?: boolean;
}

export interface ApiErrorBody {
  error: string;
  message: string;
}
