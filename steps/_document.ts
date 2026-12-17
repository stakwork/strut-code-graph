/**
 * A Concept for each repository a person turned `document` on for, named
 * `owner/repo`: what the repository is for, how to build and run it, its
 * layout, how it ships and which workspaces include it, written by a model
 * from the repository's own README, AGENTS.md and manifests at its head.
 *
 * A Concept is a function of what it is written from, so a hash of that
 * decides when it is written again, never a timer: the files at the head
 * (read again only once the head moved), and what the graph says of the
 * repository (its workspaces and how it ships). It is changed in place,
 * so its history stays. A hash of its text as written is kept beside: a
 * Concept whose text is not that was edited by someone, or is someone
 * else's, and is left alone.
 *
 * It sits under `Codebase` and under the Concept of each workspace that
 * includes the repository (`<workspace> workspace`, which stadeum/pods
 * writes at a bake), when the box has them. The workspaces and the root
 * are stadeum/code's, read by type and by name as the repositories are:
 * this package requires no package.
 *
 * What a run keeps is on the repository's `CodeIndex`: `documented` (the
 * commit the files were read at), `document_inputs` (`<files>.<graph>`,
 * a hash of each half) and `document_text`.
 */
import { all, chunks, graph, hashOf, indexes, record, repositories, said, strut, text, type Ctx, type Found, type Index, type Status } from "./_graph.js";
import { read } from "./_describe.js";

const REPOSITORY = "Repository";
const WORKSPACE = "Workspace";
const INCLUDES = "INCLUDES";
const CONCEPT = "Concept";
const PARENT_OF = "PARENT_OF";
/** stadeum/code's root of the code's Concepts. */
const ROOT = "Codebase";
/** A workspace's Concept, as stadeum/pods names it. */
const workspaceConcept = (workspace: string) => `${workspace} workspace`;

/** The files a Concept is written from, matched at the repository's top
 *  level whatever their case: what it says of itself, and its manifests. */
export const SOURCES = [
  "README.md",
  "README",
  "README.rst",
  "README.txt",
  "AGENTS.md",
  "CLAUDE.md",
  "package.json",
  "strut.yaml",
  "Cargo.toml",
  "go.mod",
  "pyproject.toml",
  "requirements.txt",
  "Gemfile",
  "pom.xml",
  "build.gradle",
  "build.gradle.kts",
  "Package.swift",
  "composer.json",
  "mix.exs",
  "Makefile",
  "Dockerfile",
  "docker-compose.yml",
  "compose.yml",
];

/** The most of one file handed to the model, in characters. */
export const MAX_SOURCE_CHARS = 40_000;

/** The most entries of the top level listed. */
const MAX_LISTED = 200;

/** A repository's Concept's name: `owner/repo`, the last two parts of its address. */
export function conceptName(url: string): string {
  const path = url.replace(/[?#].*$/, "").replace(/\/+$/, "").replace(/\.git$/, "");
  return path.split(/[/:]/).filter(Boolean).slice(-2).join("/");
}

// ── the box ───────────────────────────────────────────────────────────────

/** A repository as its Concept speaks of it. */
interface Repo {
  ref_id: string;
  url: string;
  head?: string;
  /** How it ships, in words. */
  ships: string;
  /** The workspaces that include it, by name, sorted. */
  workspaces: string[];
}

/** The repositories, and the Concepts a repository's Concept sits under. */
interface Box {
  repos: Map<string, Repo>;
  root?: Found;
  /** Each workspace's Concept, by the workspace's name. */
  spaces: Map<string, Found>;
}

/** Every node of a type, or none on a server that has no such type. */
const allOf = (ctx: Ctx, type: string) => all(ctx, type).catch((): Found[] => []);

/** How a repository ships, as stadeum/code keeps it on its node. */
function shipsOf(p: Record<string, unknown>): string {
  const ships = text(p["ships"]);
  const image = text(p["image"]);
  const promote = text(p["promote"]);
  const how = ships === "image" ? `as an image${image ? `, ${image}` : ""}` : ships === "branch" ? "as a branch" : ships === "release" ? "by releases" : "not said";
  return promote && ships ? `${how}, promoted by ${promote}` : how;
}

/** The Concepts of these names, by name. */
export async function concepts(ctx: Ctx, names: string[]): Promise<Map<string, Found>> {
  const out = new Map<string, Found>();
  for (const some of chunks([...new Set(names)], 500)) {
    const { nodes } = await graph<{ nodes: Found[] }>(ctx, "find", { node_type: CONCEPT, where: { name: { in: some } }, limit: 500 });
    for (const n of nodes) {
      const name = text(n.properties["name"]);
      if (name) out.set(name, n);
    }
  }
  return out;
}

async function boxOf(ctx: Ctx): Promise<Box> {
  const [repoNodes, spaceNodes] = await Promise.all([allOf(ctx, REPOSITORY), allOf(ctx, WORKSPACE)]);
  const byRef = new Map(repoNodes.map((n) => [n.ref_id, n]));
  const spaceName = new Map(spaceNodes.flatMap((n) => (text(n.properties["name"]) ? [[n.ref_id, text(n.properties["name"])!] as const] : [])));
  const members = new Map<string, string[]>();
  for (const ids of chunks([...spaceName.keys()], 1000)) {
    for (const among of chunks([...byRef.keys()], 5000)) {
      const { edges } = await graph<{ edges: Array<{ source: string; target: string; edge_type: string }> }>(ctx, "graph-edges", { ref_ids: ids, among });
      for (const e of edges) {
        const space = spaceName.get(e.source);
        if (e.edge_type === INCLUDES && space && byRef.has(e.target)) (members.get(e.target) ?? members.set(e.target, []).get(e.target)!).push(space);
      }
    }
  }
  const repos = new Map<string, Repo>();
  for (const n of repoNodes) {
    const url = text(n.properties["url"]);
    if (!url) continue;
    const head = text(n.properties["head"]);
    repos.set(url, { ref_id: n.ref_id, url, ...(head ? { head } : {}), ships: shipsOf(n.properties), workspaces: [...new Set(members.get(n.ref_id) ?? [])].sort() });
  }
  const names = [...spaceName.values()];
  const found = await concepts(ctx, [ROOT, ...names.map(workspaceConcept)]);
  const spaces = new Map(names.flatMap((name) => (found.has(workspaceConcept(name)) ? [[name, found.get(workspaceConcept(name))!] as const] : [])));
  return { repos, ...(found.has(ROOT) ? { root: found.get(ROOT)! } : {}), spaces };
}

/** A hash of a Concept's text as the graph holds it. */
export const textOf = (page: Found) => hashOf(`${text(page.properties["description"]) ?? ""}\n${text(page.properties["docs"]) ?? ""}`);

/**
 * How a Concept's text is changed in place, as `graph/edit-node`'s config,
 * so its history keeps each version: a Concept that has docs takes new
 * docs only as an edit of them.
 */
export function textChange(page: Found, o: { description?: string; docs: string }): { node_data?: Record<string, string>; edits?: Array<{ old: string; new: string }> } {
  const was = text(page.properties["docs"]);
  const node_data = o.description !== undefined ? { description: o.description } : undefined;
  if (!was) return { node_data: { ...node_data, docs: o.docs } };
  return { ...(node_data ? { node_data } : {}), ...(was === o.docs ? {} : { edits: [{ old: was, new: o.docs }] }) };
}

/** This package wrote the Concept and nobody has changed it since. */
const ours = (page: Found, index: Index | undefined) => !!index?.documentText && textOf(page) === index.documentText;

/** What the graph says of a repository that its Concept speaks of, as a hash. */
const graphHash = (name: string, repo: Repo) => hashOf([name, repo.workspaces.join("\n"), repo.ships].join("\0"));

/**
 * Put a repository's Concept under `Codebase` and under the Concept of
 * each workspace that includes it, and out from under any other
 * workspace's. A link from any other Concept is someone else's, and stays.
 */
async function place(ctx: Ctx, ref: string, box: Box, repo: Repo): Promise<void> {
  const want = new Set([box.root?.ref_id, ...repo.workspaces.map((w) => box.spaces.get(w)?.ref_id)].filter((r): r is string => !!r));
  const managed = [box.root?.ref_id, ...[...box.spaces.values()].map((p) => p.ref_id)].filter((r): r is string => !!r);
  if (!managed.length) return;
  const { edges } = await graph<{ edges: Array<{ source: string; target: string; edge_type: string }> }>(ctx, "graph-edges", { ref_ids: [ref], among: managed });
  const have = new Set(edges.filter((e) => e.edge_type === PARENT_OF && e.target === ref).map((e) => e.source));
  for (const parent of want) if (!have.has(parent)) await graph(ctx, "create-triplet", { source_ref_id: parent, target_ref_id: ref, edge_type: PARENT_OF });
  for (const parent of have) if (!want.has(parent)) await graph(ctx, "delete-edge", { source_ref_id: parent, target_ref_id: ref, edge_type: PARENT_OF });
}

// ── what it is written from ───────────────────────────────────────────────

/** The names at a checkout's top level, a folder's with a `/`. */
async function topLevel(ctx: Ctx, cwd: string): Promise<string[]> {
  const shell = ctx.services?.shell;
  if (!shell) throw new Error("this strut server runs no programs for a step");
  // -z: a name as it is, never quoted.
  const out = await shell({ cmd: "git", args: ["ls-tree", "-z", "HEAD"], cwd, timeoutMs: 60_000, maxOutputChars: 2 ** 24 });
  if (out.code !== 0) throw new Error(`git could not list the repository: ${out.stderr.trim() || `exit code ${out.code}`}`);
  return out.stdout
    .split("\0")
    .flatMap((entry) => {
      const tab = entry.indexOf("\t");
      if (tab < 0) return [];
      const name = entry.slice(tab + 1);
      return [entry.slice(0, tab).trim().split(/\s+/)[1] === "tree" ? `${name}/` : name];
    })
    .sort();
}

/** A file handed to the model. */
export interface Source {
  path: string;
  text: string;
}

/** The top level of a repository at a commit, and the files of `wanted` there, in `wanted`'s order. */
async function sourcesAt(ctx: Ctx, url: string, commit: string, wanted: string[]): Promise<{ listing: string[]; files: Source[] }> {
  const checkout = await strut<{ path: string }>(ctx, "git/checkout", { repo: url, ref: commit });
  const listing = await topLevel(ctx, checkout.path);
  const order = new Map(wanted.map((name, i) => [name.toLowerCase(), i]));
  const picked = listing.filter((name) => order.has(name.toLowerCase())).sort((a, b) => order.get(a.toLowerCase())! - order.get(b.toLowerCase())!);
  const files: Source[] = [];
  for (const path of picked) {
    const source = await read(ctx, checkout.path, path);
    if (source?.trim()) files.push({ path, text: cut(source, MAX_SOURCE_CHARS) });
  }
  return { listing, files };
}

const cut = (s: string, most: number) => (s.length > most ? `${s.slice(0, most)}\n[… ${(s.length - most).toLocaleString("en-US")} more characters]` : s);

/** What the model is told when the Concept that says how is not there to read. */
const FALLBACK =
  "Write this repository's Concept from its own files: `description`, one line on what the repository is, and `docs`, markdown: what it is for, how to build and run it, its layout, how it ships, which workspaces include it, and where its full docs are. Say only what the files show.";

/** The whole prompt of one call. */
export function promptFor(o: { instructions: string; name: string; url: string; workspaces: string[]; ships: string; listing: string[]; files: Source[] }): string {
  const listed = o.listing.length > MAX_LISTED ? [...o.listing.slice(0, MAX_LISTED), `… ${o.listing.length - MAX_LISTED} more`] : o.listing;
  return [
    o.instructions.trim() || FALLBACK,
    "",
    `Repository: ${o.name} (${o.url})`,
    `Workspaces that include it: ${o.workspaces.length ? o.workspaces.join(", ") : "none"}`,
    `How it ships: ${o.ships}`,
    "",
    "Its top level:",
    "<listing>",
    ...listed,
    "</listing>",
    "",
    ...o.files.flatMap((f) => [`<file path="${f.path}">`, f.text.replace(/\n$/, ""), "</file>", ""]),
    "Write the repository's Concept: `description` and `docs`.",
  ].join("\n");
}

// ── a run ─────────────────────────────────────────────────────────────────

/** One Concept a call writes. */
export interface Asked {
  url: string;
  /** The Concept's name. */
  name: string;
  /** The commit its files were read at, and a hash of what it is written from. */
  head: string;
  inputs: string;
}

export interface Prepared {
  /** One prompt for each Concept to write, and beside it which one. */
  prompts: string[];
  asked: Asked[];
  /** Repositories whose Concept is as its sources say already. */
  unchanged: string[];
  /** Repositories whose Concept someone edited, or that is someone else's: left alone. */
  edited: string[];
  /** Repositories passed by this run, and why. */
  skipped: Array<{ url: string; why: string }>;
}

/**
 * What to ask the model: a prompt for the Concept of each repository whose
 * `document` is on (or the one named) whose sources changed since its
 * Concept was written. One whose sources did not change is only put where
 * it belongs: under a workspace's Concept made since, out from under the
 * Concept of a workspace that no longer includes it.
 */
export async function sources(ctx: Ctx, cfg: { url?: string; instructions?: string; files?: string[] }): Promise<Prepared> {
  const all = await indexes(ctx);
  const urls = cfg.url ? [cfg.url] : [...all.values()].filter((i) => i.document).map((i) => i.repo).sort();
  const out: Prepared = { prompts: [], asked: [], unchanged: [], edited: [], skipped: [] };
  if (!urls.length) return out;
  const box = await boxOf(ctx);
  const pages = await concepts(ctx, urls.map(conceptName));
  for (const url of urls) {
    const repo = box.repos.get(url);
    if (!repo) {
      out.skipped.push({ url, why: "not one of the box's repositories" });
      continue;
    }
    if (!repo.head) {
      out.skipped.push({ url, why: "its head is not known yet" });
      continue;
    }
    const index = all.get(url);
    const name = conceptName(url);
    const page = pages.get(name);
    if (page && !ours(page, index)) {
      out.edited.push(url);
      continue;
    }
    try {
      const fromGraph = graphHash(name, repo);
      // Read at this head already, and nothing the graph says of it changed.
      if (page && index?.documented === repo.head && index.documentInputs?.endsWith(`.${fromGraph}`)) {
        await place(ctx, page.ref_id, box, repo);
        out.unchanged.push(url);
        continue;
      }
      const { listing, files } = await sourcesAt(ctx, url, repo.head, cfg.files?.length ? cfg.files : SOURCES);
      const inputs = `${hashOf([listing.join("\n"), ...files.map((f) => `${f.path}\0${f.text}`)].join("\0\0"))}.${fromGraph}`;
      // A head that changed none of them.
      if (page && index?.documentInputs === inputs) {
        await record(ctx, url, index, { documented: repo.head }, []);
        await place(ctx, page.ref_id, box, repo);
        out.unchanged.push(url);
        continue;
      }
      out.prompts.push(promptFor({ instructions: cfg.instructions ?? "", name, url, workspaces: repo.workspaces, ships: repo.ships, listing, files }));
      out.asked.push({ url, name, head: repo.head, inputs });
    } catch (err) {
      out.skipped.push({ url, why: said(err) });
    }
  }
  return out;
}

export interface Written {
  /** The Concepts written, by name. */
  written: string[];
  /** Calls that did not answer, or Concepts that could not be written: tried again at the next run. */
  failed: Array<{ url: string; why: string }>;
  /** Repositories whose Concept someone edited while the call ran: left alone. */
  edited: string[];
  /** What the calls cost, in dollars. */
  cost: number;
}

/** One line, as a description is. */
export const line = (s: unknown) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim() : "");

/**
 * Write each answer, `{ description, docs }`, as its repository's Concept:
 * made the first time, changed in place after that, then put where it
 * belongs. Then its `CodeIndex` keeps what it was written from and a hash
 * of its text as the graph holds it.
 */
export async function documents(ctx: Ctx, cfg: { asked: Asked[]; answers: unknown[] }): Promise<Written> {
  const out: Written = { written: [], failed: [], edited: [], cost: 0 };
  if (!cfg.asked.length) return out;
  const box = await boxOf(ctx);
  const all = await indexes(ctx);
  const pages = await concepts(ctx, cfg.asked.map((a) => a.name));
  for (const [i, a] of cfg.asked.entries()) {
    const answer = cfg.answers[i] as { description?: unknown; docs?: unknown; cost?: unknown } | undefined;
    if (typeof answer?.cost === "number" && Number.isFinite(answer.cost)) out.cost += answer.cost;
    const description = line(answer?.description);
    const docs = typeof answer?.docs === "string" ? answer.docs.trim() : "";
    if (!description || !docs) {
      out.failed.push({ url: a.url, why: "the call did not answer" });
      continue;
    }
    const index = all.get(a.url);
    const page = pages.get(a.name);
    if (page && !ours(page, index)) {
      out.edited.push(a.url);
      continue;
    }
    try {
      let ref: string;
      if (!page) {
        ref = (await graph<{ ref_id: string }>(ctx, "create-node", { node_type: CONCEPT, node_data: { name: a.name, description, docs } })).ref_id;
      } else {
        ref = page.ref_id;
        await graph(ctx, "edit-node", { ref_id: ref, ...textChange(page, { description, docs }) });
      }
      const now = (await concepts(ctx, [a.name])).get(a.name);
      if (!now) throw new Error(`${a.name} was written and is not in the graph`);
      await record(ctx, a.url, index, { documented: a.head, document_inputs: a.inputs, document_text: textOf(now) }, []);
      const repo = box.repos.get(a.url);
      if (repo) await place(ctx, ref, box, repo);
      out.written.push(a.name);
    } catch (err) {
      out.failed.push({ url: a.url, why: said(err) });
    }
  }
  out.cost = Math.round(out.cost * 10000) / 10000;
  return out;
}

// ── what a person sees, and a repository that leaves ──────────────────────

/** Statuses with their Concept: its name once written, and whether someone edited it since. */
export async function withConcepts(ctx: Ctx, list: Status[]): Promise<Array<Status & { concept?: string; edited?: true }>> {
  const on = list.filter((s) => s.document);
  if (!on.length) return list;
  const all = await indexes(ctx);
  const pages = await concepts(ctx, on.map((s) => conceptName(s.url)));
  return list.map((s) => {
    const page = s.document ? pages.get(conceptName(s.url)) : undefined;
    if (!page) return s;
    return ours(page, all.get(s.url)) ? { ...s, concept: conceptName(s.url) } : { ...s, edited: true as const };
  });
}

/**
 * The Concept of a repository that left the box goes with it, unless
 * someone edited it: theirs stays. Nothing for one still on the box (its
 * index turned off). Answers the name of the Concept deleted.
 */
export async function forgetConcept(ctx: Ctx, url: string): Promise<string | undefined> {
  if ((await repositories(ctx)).some((r) => r.url === url)) return undefined;
  const index = (await indexes(ctx)).get(url);
  if (!index?.documentText) return undefined;
  const name = conceptName(url);
  const page = (await concepts(ctx, [name])).get(name);
  if (!page || !ours(page, index)) return undefined;
  await graph(ctx, "delete-node", { ref_id: page.ref_id, reason: "its repository left the box" });
  return name;
}
