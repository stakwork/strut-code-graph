/**
 * What the features sweep reads from GitHub: a repository's changes since a
 * time (its merged pull requests, and the commits made straight to its
 * default branch), and one change as text for a model. Ported from
 * stakgraph's `mcp/src/lab/concepts` (`steps/fetch-changes.ts`, `pr.ts`
 * and `commit.ts`).
 *
 * Read through the step's own `ctx.services.http`, with the run's token for
 * the repository's host (`secrets.git(url)`, which strut hands a package
 * whose strut.yaml says `requires.git: true`), sent only when there is one.
 * The API's address is an input, so a test points it at a stand-in; the
 * token goes only to GitHub's own API, and any other address is read with
 * none, so a workflow's params can never send the person's token elsewhere.
 */
import { said, type Ctx } from "./_graph.js";

/** GitHub's REST API. */
export const API = "https://api.github.com";

/** The address is GitHub's own API: the only one the run's token is sent to. */
export function isGitHubApi(api: string): boolean {
  try {
    return new URL(api).origin === new URL(API).origin;
  } catch {
    return false;
  }
}

/** The most lines of one file's patch handed to the model. */
export const MAX_PATCH_LINES = 100;

/** How many pages of 100 one listing reads at most: a runaway guard. */
const MAX_PAGES = 100;

/** A repository on GitHub, as its address names it. Undefined for another host. */
export function githubRepo(url: string): { owner: string; repo: string } | undefined {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return undefined;
  }
  if (u.hostname !== "github.com" && u.hostname !== "www.github.com") return undefined;
  const [owner, repo] = u.pathname.replace(/\.git$/, "").split("/").filter(Boolean);
  return owner && repo ? { owner, repo } : undefined;
}

/** One repository's API, read as the run's person. */
export interface GitHub {
  owner: string;
  repo: string;
  /** GET a path of the API, `/repos/<owner>/<repo>` and below. */
  get(path: string, query?: Record<string, string | number>): Promise<any>;
}

/** Why GitHub refused, in a sentence a person can act on. */
function refused(status: number, path: string, body: unknown, token: boolean, headers: Record<string, string>): string {
  const message = typeof (body as { message?: unknown })?.message === "string" ? (body as { message: string }).message : "";
  if (status === 401) return `GitHub refused the token (401${message ? `: ${message}` : ""}): it has expired or was revoked. Connect GitHub again.`;
  if ((status === 403 || status === 429) && headers["x-ratelimit-remaining"] === "0") return `GitHub's rate limit is spent (${status}): the next run tries again.`;
  if (status === 403) return `GitHub refused ${path} (403${message ? `: ${message}` : ""}): the token may not read this repository.`;
  if (status === 404) return `GitHub has no ${path} this run may read (404): the repository is private and ${token ? "the token cannot read it" : "there is no GitHub token here"}, or its address changed.`;
  return `GitHub answered ${status} for ${path}${message ? `: ${message}` : ""}`;
}

/** The repository's API, or undefined for one that is not on GitHub. */
export async function github(ctx: Ctx, url: string, api = API): Promise<GitHub | undefined> {
  const at = githubRepo(url);
  if (!at) return undefined;
  const http = ctx.services?.http;
  if (!http) throw new Error("this strut server gives a step no http, so stadeum/code-graph cannot read GitHub");
  const token = isGitHubApi(api) ? await ctx.services?.secrets?.git?.(url) : undefined;
  const base = `${api.replace(/\/+$/, "")}/repos/${at.owner}/${at.repo}`;
  return {
    ...at,
    async get(path, query) {
      const res = await http(`${base}${path}`, {
        headers: {
          accept: "application/vnd.github+json",
          "x-github-api-version": "2022-11-28",
          "user-agent": "stadeum-code-graph",
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        ...(query ? { query } : {}),
        timeout: 60_000,
      });
      if (!res.ok) throw new Error(refused(res.status, `${at.owner}/${at.repo}${path}`, res.body, !!token, res.headers));
      return res.body;
    },
  };
}

/** Every page of a listing, 100 at a time, until a short page, or until `enough` says so of a page. */
async function pages(gh: GitHub, path: string, query: Record<string, string | number>, enough?: (page: any[]) => boolean): Promise<any[]> {
  const out: any[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const items = await gh.get(path, { ...query, per_page: 100, page });
    if (!Array.isArray(items)) throw new Error(`GitHub answered ${gh.owner}/${gh.repo}${path} with no list`);
    out.push(...items);
    if (items.length < 100 || enough?.(items)) break;
  }
  return out;
}

/** A time as one form, so two can be compared as text and as dates. */
export const iso = (t: string) => new Date(t).toISOString();

/** One change the sweep reads. */
export interface Change {
  kind: "pull_request" | "commit";
  /** `#<number>`, or the commit's sha. */
  id: string;
  number?: number;
  sha?: string;
  /** A pull request's title, or the commit message's first line. */
  title: string;
  url: string;
  /** When it merged, or was committed (ISO). */
  at: string;
}

/** Oldest first; two at the same second by kind, then id, so the order never changes. */
export const byTime = (a: Change, b: Change) => Date.parse(a.at) - Date.parse(b.at) || a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id, "en", { numeric: true });

/**
 * The changes since `since` (ISO): those after it, and those at exactly it
 * that are not in `read`. Merged pull requests are read newest-updated
 * first and stop at the first page that reaches back before `since` (none
 * past it can have merged since: merging updates a pull request), so a busy
 * repository costs a page or two. Commits on the default branch since then
 * are read too, and kept when they belong to no merged pull request: the
 * merge commits of the pull requests just read are known as theirs, a
 * commit merged in from a branch comes with the merge that brought it (only
 * the branch's own first-parent line is read), and any other is asked
 * about. Oldest first.
 */
export async function changesSince(gh: GitHub, since: string, read: string[]): Promise<Change[]> {
  const from = Date.parse(since);
  const done = new Set(read);
  const isNew = (at: string, id: string) => Date.parse(at) > from || (Date.parse(at) === from && !done.has(id));
  const out: Change[] = [];
  const merges = new Set<string>();
  const pulls = await pages(gh, "/pulls", { state: "closed", sort: "updated", direction: "desc" }, (page) => {
    const last = page.at(-1);
    return !!last?.updated_at && Date.parse(last.updated_at) < from;
  });
  for (const pr of pulls) {
    if (!pr?.merged_at) continue;
    if (typeof pr.merge_commit_sha === "string") merges.add(pr.merge_commit_sha);
    const at = iso(pr.merged_at);
    const id = `#${pr.number}`;
    if (isNew(at, id)) out.push({ kind: "pull_request", id, number: pr.number, title: String(pr.title ?? ""), url: String(pr.html_url ?? ""), at });
  }
  const commits = await pages(gh, "/commits", { since: iso(since) });
  const line = firstParents(commits);
  for (const c of commits) {
    if (!c?.sha || !c.commit) continue;
    const at = iso(c.commit.committer?.date ?? c.commit.author?.date ?? since);
    if (!isNew(at, c.sha) || merges.has(c.sha) || (line && !line.has(c.sha))) continue;
    const pulls = await gh.get(`/commits/${c.sha}/pulls`);
    if (Array.isArray(pulls) && pulls.some((p) => p?.merged_at)) continue;
    out.push({ kind: "commit", id: c.sha, sha: c.sha, title: String(c.commit.message ?? "").split("\n")[0]!.trim(), url: String(c.html_url ?? ""), at });
  }
  return out.sort(byTime);
}

/**
 * The commits of a listing (newest first, from the head) on the branch's own
 * line: the head, its first parent, and so on. Undefined when the listing
 * does not say each commit's parents.
 */
export function firstParents(commits: any[]): Set<string> | undefined {
  if (!commits.length || !commits.every((c) => Array.isArray(c?.parents))) return undefined;
  const bySha = new Map(commits.map((c) => [c.sha, c]));
  const out = new Set<string>();
  for (let c = commits[0]; c && !out.has(c.sha); c = bySha.get(c.parents[0]?.sha)) out.add(c.sha);
  return out;
}

// ── one change as text ────────────────────────────────────────────────────

const cut = (s: string, most: number) => (s.length > most ? `${s.slice(0, most)}… [${(s.length - most).toLocaleString("en-US")} more characters]` : s);

/** A patch cut at `most` lines. */
export function patchOf(patch: string, most = MAX_PATCH_LINES): string {
  const lines = patch.split("\n");
  return lines.length > most ? [...lines.slice(0, most), `… ${lines.length - most} more lines`].join("\n") : patch;
}

const quote = (s: string) => `> ${s.replace(/\n/g, "\n> ")}`;
const who = (u: any) => (typeof u?.login === "string" ? `@${u.login}` : "someone");

/** What the model is shown of one file a change touched. */
function fileText(f: any, most: number): string[] {
  const out = [`### ${f.filename}`, `${f.status ?? "modified"}, +${f.additions ?? 0} -${f.deletions ?? 0}`];
  out.push(typeof f.patch === "string" && f.patch ? ["```diff", patchOf(f.patch, most), "```"].join("\n") : "(no patch: a binary file, or too large)");
  return out;
}

/** How much of a pull request is shown. */
const LIMITS = { files: 50, description: 5000, comment: 500, comments: 50, reviews: 20 };

/** A pull request as text: its title, body, files with their patches, reviews, comments and commits (stakgraph's `pr.ts`). */
export function pullRequestText(o: { pr: any; files: any[]; reviews: any[]; reviewComments: any[]; comments: any[]; commits: any[] }, most = MAX_PATCH_LINES): string {
  const { pr } = o;
  const sections: string[] = [
    [
      `# Pull request #${pr.number}: ${pr.title}`,
      "",
      `Author: ${who(pr.user)}`,
      `Merged: ${pr.merged_at ?? "not merged"}${pr.merged_by ? ` by ${who(pr.merged_by)}` : ""}`,
      `Branch: ${pr.head?.ref ?? "?"} into ${pr.base?.ref ?? "?"}`,
      `Changes: ${pr.changed_files ?? o.files.length} files, +${pr.additions ?? 0} -${pr.deletions ?? 0}`,
      `URL: ${pr.html_url ?? ""}`,
    ].join("\n"),
  ];
  if (typeof pr.body === "string" && pr.body.trim()) sections.push(`## Description\n\n${cut(pr.body.trim(), LIMITS.description)}`);
  const shown = o.files.slice(0, LIMITS.files);
  sections.push(
    [`## Files changed (${shown.length} of ${o.files.length})`, ...(shown.length < o.files.length ? [`${o.files.length - shown.length} more files are not shown.`] : []), ...shown.flatMap((f) => fileText(f, most))].join("\n\n"),
  );
  const reviews = o.reviews.filter((r) => typeof r?.body === "string" && r.body.trim() && r.state !== "COMMENTED").slice(0, LIMITS.reviews);
  if (reviews.length) sections.push(["## Reviews", ...reviews.map((r) => `${who(r.user)}, ${String(r.state).toLowerCase().replace(/_/g, " ")}:\n${quote(cut(r.body.trim(), LIMITS.comment))}`)].join("\n\n"));
  const inline = o.reviewComments.slice(0, LIMITS.comments);
  if (inline.length) {
    sections.push(
      [
        `## Review comments (${inline.length} of ${o.reviewComments.length})`,
        ...inline.map((c) => `${who(c.user)} on ${c.path ?? "?"}, line ${c.line ?? c.original_line ?? "?"}:\n${quote(cut(String(c.body ?? ""), LIMITS.comment))}`),
      ].join("\n\n"),
    );
  }
  const talk = o.comments.slice(0, LIMITS.comments);
  if (talk.length) sections.push([`## Discussion (${talk.length} of ${o.comments.length})`, ...talk.map((c) => `${who(c.user)}:\n${quote(cut(String(c.body ?? ""), LIMITS.comment))}`)].join("\n\n"));
  sections.push(
    [
      `## Commits (${o.commits.length})`,
      ...o.commits.map((c) => `- ${String(c.sha ?? "").slice(0, 7)} ${c.commit?.author?.name ?? "someone"}: ${String(c.commit?.message ?? "").split("\n")[0]}`),
    ].join("\n"),
  );
  return sections.join("\n\n");
}

/** A commit as text: its message, and its files with their patches (stakgraph's `commit.ts`). */
export function commitText(c: any, most = MAX_PATCH_LINES): string {
  const message = String(c.commit?.message ?? "").trim();
  const [title, ...rest] = message.split("\n");
  const files: any[] = Array.isArray(c.files) ? c.files : [];
  return [
    [
      `# Commit ${String(c.sha ?? "").slice(0, 7)}: ${title ?? ""}`,
      "",
      `Author: ${c.commit?.author?.name ?? who(c.author)}`,
      `Date: ${c.commit?.committer?.date ?? c.commit?.author?.date ?? "?"}`,
      `URL: ${c.html_url ?? ""}`,
    ].join("\n"),
    ...(rest.join("\n").trim() ? [`## Message\n\n${rest.join("\n").trim()}`] : []),
    [`## Files changed (${files.length})`, ...files.flatMap((f) => fileText(f, most))].join("\n\n"),
    `## Stats\n\n+${c.stats?.additions ?? 0} -${c.stats?.deletions ?? 0}`,
  ].join("\n\n");
}

/** One change, read from GitHub: its text for the model, and every path it changed. */
export async function changeText(gh: GitHub, change: Change): Promise<{ text: string; files: string[] }> {
  try {
    if (change.kind === "commit") {
      const c = await gh.get(`/commits/${change.sha}`);
      return { text: commitText(c), files: (Array.isArray(c?.files) ? c.files : []).map((f: any) => String(f.filename)) };
    }
    const n = change.number;
    const pr = await gh.get(`/pulls/${n}`);
    // What the pull request says it has none of is not asked for.
    const none = (count: unknown) => count === 0;
    const [files, reviews, reviewComments, comments, commits] = await Promise.all([
      pages(gh, `/pulls/${n}/files`, {}),
      gh.get(`/pulls/${n}/reviews`, { per_page: 100 }),
      none(pr?.review_comments) ? [] : gh.get(`/pulls/${n}/comments`, { per_page: 100 }),
      none(pr?.comments) ? [] : gh.get(`/issues/${n}/comments`, { per_page: 100 }),
      gh.get(`/pulls/${n}/commits`, { per_page: 100 }),
    ]);
    const list = (v: unknown) => (Array.isArray(v) ? v : []);
    return {
      text: pullRequestText({ pr, files, reviews: list(reviews), reviewComments: list(reviewComments), comments: list(comments), commits: list(commits) }),
      files: files.map((f: any) => String(f.filename)),
    };
  } catch (err) {
    throw new Error(`could not read ${change.kind === "commit" ? `commit ${change.sha?.slice(0, 7)}` : `pull request ${change.id}`} of ${gh.owner}/${gh.repo}: ${said(err)}`);
  }
}
