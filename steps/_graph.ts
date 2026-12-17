/**
 * What every step of stadeum/code-graph shares: the index of a repository's
 * code, and how one pass brings it up to a commit.
 *
 * The index is over git, not a copy of it. A node says where a piece of
 * code is (its repository, path and lines) and carries a hash of its text;
 * the text is read from the repository when it is wanted. So a pass is a
 * comparison: parse the whole repository at its head (stakgraph's `graph`
 * command, which prints every node and link without the source), read what
 * the graph holds for the repository, and write only the difference. A
 * node's identity has no line number in it, so code that only moved keeps
 * its node, and whatever was later written on that node stays.
 *
 * Two hashes carry the comparison, both on the node:
 *
 *   - `hash`, of its text: the node is written again when it differs;
 *   - `links`, of the links out of it: they are compared with the graph's
 *     only when it differs, and it is written AFTER they are, so a pass
 *     that died half way is finished by the next one.
 *
 * The repositories are another package's (`Repository`, by its `url` and
 * `head`: stadeum/code keeps them). This one reads them by type name and
 * requires no package. How far each repository's index has come is this
 * package's own node, `CodeIndex`.
 *
 * The graph is reached through strut's own `graph/*` steps, and git through
 * its `git/checkout`, each run with this step's context so strut's rules
 * hold as they do for any caller.
 */
import { createHash } from "node:crypto";

export const REPOSITORY = "Repository";
export const INDEX = "CodeIndex";
export const FILE = "CodeFile";
export const FUNCTION = "CodeFunction";
export const CLASS = "CodeClass";
export const DATA_MODEL = "CodeDataModel";
export const ENDPOINT = "CodeEndpoint";
const REQUEST = "CodeRequest";
export const PAGE = "CodePage";
const TEST = "CodeTest";

/** The parser's node types that are kept, and the graph type each becomes.
 *  The rest (variables, import blocks, directories, libraries) are not
 *  indexed: git has them. */
export const KINDS: Record<string, { type: string; kind?: string }> = {
  File: { type: FILE },
  Function: { type: FUNCTION },
  Class: { type: CLASS, kind: "class" },
  Trait: { type: CLASS, kind: "trait" },
  Datamodel: { type: DATA_MODEL },
  Endpoint: { type: ENDPOINT },
  Request: { type: REQUEST },
  Page: { type: PAGE },
  UnitTest: { type: TEST, kind: "unit" },
  IntegrationTest: { type: TEST, kind: "integration" },
  E2etest: { type: TEST, kind: "e2e" },
};

/** The graph types this package keeps for a repository's code. */
export const TYPES = [...new Set(Object.values(KINDS).map((k) => k.type))];

const SYMBOLS = [FUNCTION, CLASS, DATA_MODEL, ENDPOINT, REQUEST, PAGE, TEST];

/** The links that are kept: the parser's edge, from which type to which.
 *  Each is declared in the source type's `graph/<Type>.yaml`; the package's
 *  test holds the two to each other. */
export const LINKS: Array<{ edge: string; source: string; targets: string[] }> = [
  { edge: "CONTAINS", source: FILE, targets: SYMBOLS },
  { edge: "IMPORTS", source: FILE, targets: [FUNCTION, CLASS, DATA_MODEL] },
  { edge: "CALLS", source: FUNCTION, targets: [FUNCTION, REQUEST, ENDPOINT] },
  { edge: "CALLS", source: TEST, targets: [FUNCTION, REQUEST, ENDPOINT] },
  { edge: "CALLS", source: REQUEST, targets: [ENDPOINT] },
  { edge: "HANDLER", source: ENDPOINT, targets: [FUNCTION] },
  { edge: "IMPLEMENTS", source: CLASS, targets: [CLASS] },
  { edge: "RENDERS", source: PAGE, targets: [FUNCTION, CLASS] },
];

const EDGES = new Set(LINKS.map((l) => l.edge));

/** What is left out of every pass unless the workflow says otherwise:
 *  code a repository carries but did not write. */
export const EXCLUDE = ["**/node_modules/**", "**/vendor/**", "**/dist/**", "**/.next/**", "**/target/**"];

/** The largest file parsed, in bytes. The parser's own default is 500 KB,
 *  which is under some hand-written files. */
export const MAX_FILE_SIZE = 2_000_000;

// ── strut ─────────────────────────────────────────────────────────────────

interface StepDef {
  input: { parse(v: unknown): unknown };
  run(cfg: unknown, ctx: unknown): Promise<unknown>;
}

interface ShellResult {
  code: number | null;
  stdout: string;
  stderr: string;
  truncated: boolean;
  timedOut: boolean;
}

/** The part of strut's step context these steps read. */
export interface Ctx {
  runId?: string;
  registry?: Record<string, StepDef | undefined>;
  services?: {
    shell?: (req: { cmd: string; args?: string[]; cwd: string; env?: Record<string, string>; timeoutMs?: number; maxOutputChars?: number }) => Promise<ShellResult>;
    artifacts?: { dir(runId: string): Promise<string>; read?(runId: string, relPath: string): Promise<Uint8Array> };
    dataDir?: string;
    http?: (url: string, opts?: { method?: string; headers?: Record<string, string>; query?: Record<string, string | number | boolean>; timeout?: number }) => Promise<{ status: number; ok: boolean; headers: Record<string, string>; body: unknown }>;
    /** `git(url)`: the run's token for a repository's host, held because strut.yaml says `requires.git: true`. */
    secrets?: { get(name: string): Promise<string | undefined>; git?(url: string): Promise<string | undefined> };
  };
}

export const asCtx = (ctx: unknown): Ctx => ctx as Ctx;

/** Run one of strut's own steps with this step's context. A graph step
 *  answers a failure as text: that is thrown. */
export async function strut<T>(ctx: Ctx, type: string, config: Record<string, unknown>): Promise<T> {
  const def = ctx.registry?.[type];
  if (!def) throw new Error(`stadeum/code-graph needs strut's ${type} step, and this strut server has none`);
  const out = await def.run(def.input.parse(config), ctx);
  if (typeof out === "string" && type.startsWith("graph/")) throw new Error(out);
  return out as T;
}

export const graph = <T>(ctx: Ctx, step: string, config: Record<string, unknown>) => strut<T>(ctx, `graph/${step}`, config);

/** `fn` on every item, `n` at a time. */
export async function pool<T>(items: T[], n: number, fn: (item: T) => Promise<unknown>): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await fn(items[next++]!);
  };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
}

export const chunks = <T>(xs: T[], size: number): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += size) out.push(xs.slice(i, i + size));
  return out;
};

export const text = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);

export const hashOf = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);

/**
 * A node's identity: a hash of the repository's address and the parser's
 * key (type, path and name, with no line number). A hash, not the two as
 * text, because strut compares identities with case and punctuation taken
 * out: `fooBar` and `foo_bar` in one file would be one node.
 */
export const codeId = (url: string, parsedKey: string) => createHash("sha256").update(`${url}#${parsedKey}`).digest("hex").slice(0, 24);

export const said = (err: unknown) => (err instanceof Error ? err.message : String(err));

// ── what the graph holds ──────────────────────────────────────────────────

export interface Found {
  ref_id: string;
  properties: Record<string, unknown>;
}

/** Every node of a type that matches, oldest first. */
export async function all(ctx: Ctx, type: string, where?: Record<string, unknown>): Promise<Found[]> {
  const out: Found[] = [];
  let cursor: string | undefined;
  do {
    const page = await graph<{ nodes: Found[]; cursor?: string }>(ctx, "find", { node_type: type, limit: 500, ...(where ? { where } : {}), ...(cursor ? { cursor } : {}) });
    out.push(...page.nodes);
    cursor = page.cursor;
  } while (cursor);
  return out;
}

export interface Repo {
  url: string;
  head?: string;
}

/** The box's repositories, as another package keeps them. None when this
 *  server has no `Repository` type: nothing keeps repositories on it. */
export async function repositories(ctx: Ctx): Promise<Repo[]> {
  let nodes: Found[];
  try {
    nodes = await all(ctx, REPOSITORY);
  } catch {
    return [];
  }
  return nodes.flatMap((n) => {
    const url = text(n.properties["url"]);
    const head = text(n.properties["head"]);
    return url ? [{ url, ...(head ? { head } : {}) }] : [];
  });
}

export interface Index {
  ref_id: string;
  repo: string;
  commit?: string;
  /** When that pass ended, and what it holds. */
  at?: string;
  nodes?: number;
  links?: number;
  failed?: string;
  problem?: string;
  /** It is documented, a Concept of its own written from its docs: a person turned it on. */
  document?: boolean;
  /** The commit its Concept's files were read at, a hash of what it was written from, and a hash of its text as written. */
  documented?: string;
  documentInputs?: string;
  documentText?: string;
  /** Its code is indexed: a person turned it on. */
  indexing?: boolean;
  /** Its code is described as it changes: a person turned it on. */
  describe?: boolean;
  /** The commit its descriptions are of: every node described there. */
  described?: string;
  /** The commit a `describe` run is describing, from its prompts until it ends. */
  describing?: string;
  /** The size of the files indexed, in bytes. */
  bytes?: number;
  /** What its descriptions have cost, in dollars. */
  spent?: number;
  /** Its features are mapped as changes merge: a person turned it on. */
  features?: boolean;
  /** How far the features sweep has read: the time of the newest change read, and the changes read at exactly that time. */
  swept?: string;
  sweptIds?: string[];
  /** The head at the last sweep that left nothing to read. */
  sweptHead?: string;
  /** The last themes the sweep's model tagged changes with, oldest first. */
  themes?: string[];
  /** Changes found and not read yet. */
  changesLeft?: number;
  /** What its features have cost, in dollars. */
  featuresSpent?: number;
  /** Each feature Concept as the sweep last wrote it: `<name>@<hash of its text>`. */
  featureText?: string[];
  /** The files the first list named for each feature, `<name>@<path>`. */
  featureFiles?: string[];
  /** A person's choices for the first list: how many days back it reads, and how detailed it is (`fewer` or `more` features). */
  lookbackDays?: number;
  featureDetail?: string;
}

const strings = (v: unknown): string[] | undefined => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : undefined);

const num = (v: unknown): number | undefined => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : undefined;
};

const toIndex = (n: Found): Index => {
  const p = n.properties;
  const fields: Partial<Index> = {
    commit: text(p["commit"]),
    at: text(p["at"]),
    nodes: num(p["node_count"]),
    links: num(p["link_count"]),
    failed: text(p["failed"]),
    problem: text(p["problem"]),
    document: p["document"] === true || undefined,
    documented: text(p["documented"]),
    documentInputs: text(p["document_inputs"]),
    documentText: text(p["document_text"]),
    indexing: p["indexing"] === true || undefined,
    describe: p["describe"] === true || undefined,
    described: text(p["described"]),
    describing: text(p["describing"]),
    bytes: num(p["bytes"]),
    spent: num(p["spent"]),
    features: p["features"] === true || undefined,
    swept: text(p["swept"]),
    sweptIds: strings(p["swept_ids"]),
    sweptHead: text(p["swept_head"]),
    themes: strings(p["themes"]),
    changesLeft: num(p["changes_left"]),
    featuresSpent: num(p["features_spent"]),
    featureText: strings(p["feature_text"]),
    featureFiles: strings(p["feature_files"]),
    lookbackDays: num(p["lookback_days"]),
    featureDetail: text(p["feature_detail"]),
  };
  return { ref_id: n.ref_id, repo: text(p["repo"]) ?? "", ...Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)) };
};

/** How far each repository's index has come, by the repository's address. */
export async function indexes(ctx: Ctx): Promise<Map<string, Index>> {
  return new Map((await all(ctx, INDEX)).map(toIndex).map((i) => [i.repo, i]));
}

/** Write a repository's `CodeIndex`: made the first time anything is said of it. */
export async function record(ctx: Ctx, url: string, index: Index | undefined, set: Record<string, string | number | boolean | string[]>, unset: string[]): Promise<void> {
  if (!index) {
    await graph(ctx, "create-node", { node_type: INDEX, node_data: { repo: url, ...set } });
    return;
  }
  if (!Object.keys(set).length && !unset.length) return;
  await graph(ctx, "edit-node", { ref_id: index.ref_id, node_data: set, ...(unset.length ? { properties_to_be_deleted: unset } : {}) });
}

/** What a pass left on a `CodeIndex`, gone with the nodes it counted. */
const PROGRESS = ["commit", "at", "node_count", "link_count", "failed", "problem", "described", "describing", "bytes"];

/** A node of the index as the graph holds it. */
export interface Have {
  ref_id: string;
  type: string;
  key: string;
  props: Record<string, unknown>;
}

/** Every node the graph holds for a repository's code, by key. */
export async function held(ctx: Ctx, url: string): Promise<Map<string, Have>> {
  const out = new Map<string, Have>();
  for (const type of TYPES) {
    for (const n of await all(ctx, type, { repo: url })) {
      const key = text(n.properties["code_id"]);
      if (key) out.set(key, { ref_id: n.ref_id, type, key, props: n.properties });
    }
  }
  return out;
}

// ── the parser ────────────────────────────────────────────────────────────

/** One node of `stakgraph --json graph`. */
export interface ParsedNode {
  key: string;
  node_type: string;
  name: string;
  file: string;
  start: number;
  end: number;
  hash: string;
  verb?: string;
  operand?: string;
  skipped?: string;
}

export interface Parsed {
  nodes: ParsedNode[];
  edges: Array<{ source: string; edge_type: string; target: string }>;
}

/** Where a command that needs no particular directory runs. */
async function anyDir(ctx: Ctx): Promise<string> {
  if (ctx.services?.artifacts && ctx.runId) return ctx.services.artifacts.dir(ctx.runId);
  return ctx.services?.dataDir ?? "/";
}

/** Why this server cannot parse, in a sentence an admin can act on: no
 *  stakgraph on its PATH, or one from before the `graph` command. */
export async function parserProblem(ctx: Ctx): Promise<string | undefined> {
  const shell = ctx.services?.shell;
  if (!shell) return "this strut server runs no programs for a step, so stadeum/code-graph cannot run its parser";
  try {
    // An older stakgraph reads `graph` as a path and prints its own help, so the exit code alone says nothing.
    const out = await shell({ cmd: "stakgraph", args: ["graph", "--help"], cwd: await anyDir(ctx), timeoutMs: 20_000 });
    if (out.code === 0 && out.stdout.includes("stakgraph graph")) return undefined;
    return "this server's stakgraph has no `graph` command: stadeum/code-graph needs a newer stakgraph (stakwork/stakgraph#1876)";
  } catch {
    return "stakgraph is not on this server's PATH: stadeum/code-graph parses with it (stakwork/stakgraph)";
  }
}

/** A checkout's whole graph, as the parser prints it. */
async function parse(ctx: Ctx, cwd: string, opts: { exclude: string[]; maxFileSize: number }): Promise<Parsed> {
  const shell = ctx.services?.shell;
  if (!shell) throw new Error("this strut server runs no programs for a step");
  const out = await shell({
    cmd: "stakgraph",
    args: ["-q", "--json", "graph", ...opts.exclude.flatMap((glob) => ["--exclude", glob]), "."],
    cwd,
    env: { MAX_FILE_SIZE: String(opts.maxFileSize) },
    timeoutMs: 60 * 60_000,
    // The whole graph is the output: tens of megabytes on a large repository.
    maxOutputChars: 2 ** 30,
  });
  if (out.timedOut) throw new Error("stakgraph did not finish in an hour");
  if (out.truncated) throw new Error("stakgraph printed more than this step reads");
  let body: { ok?: boolean; data?: Parsed; error?: { message?: string } } | undefined;
  try {
    body = JSON.parse(out.stdout);
  } catch {
    // Said below, with what it did print.
  }
  if (out.code !== 0 || !body?.ok || !body.data) {
    const why = body?.error?.message ?? (out.stderr.trim().split("\n").slice(-3).join(" ") || `exit code ${out.code}`);
    throw new Error(`stakgraph could not parse the repository: ${why}`);
  }
  return body.data;
}

// ── a pass ────────────────────────────────────────────────────────────────

/** A node the index should hold. */
export interface Want {
  type: string;
  /** Its `code_id`. */
  key: string;
  data: Record<string, string | number>;
  /** The links out of it, each `<EDGE> <target's code_id>`, sorted. */
  out: string[];
  /** Their hash. Absent with none. */
  links?: string;
}

/**
 * A name as the words in it, lower case, so a search finds it by any of
 * them: strut's keyword index reads `subscriptionIdOf` as one word, so
 * "subscription id" never found it. Split at a change of case
 * (`subscriptionIdOf`, `HTTPServer`) and at anything not a letter or digit
 * (`foo_bar`, `Calculator.plus`, `/api/users`). Undefined when that reads
 * the same as the name: nothing to add.
 */
export function wordsOf(name: string): string | undefined {
  const words = name
    .replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, "$1 $2")
    .replace(/(\p{Lu}+)(\p{Lu}\p{Ll})/gu, "$1 $2")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .toLowerCase();
  return words && words !== name.toLowerCase() ? words : undefined;
}

/**
 * The parser's nodes that repeat another, by key, and the one each is: the
 * parser reads a TypeScript interface both as a Trait and as a Datamodel,
 * the same file, name and lines. One thing, so one node: the trait, which
 * IMPLEMENTS reaches. A data type that is only a data type (a `type` alias)
 * is kept.
 */
export function repeats(nodes: ParsedNode[]): Map<string, string> {
  const at = (n: ParsedNode) => `${n.file}\0${n.name}\0${n.operand ?? ""}\0${n.start}\0${n.end}`;
  const classes = new Map(nodes.filter((n) => n.node_type === "Trait" || n.node_type === "Class").map((n) => [at(n), n.key]));
  const out = new Map<string, string>();
  for (const n of nodes) {
    const same = n.node_type === "Datamodel" ? classes.get(at(n)) : undefined;
    if (same) out.set(n.key, same);
  }
  return out;
}

/** What a repository's index should hold, by key, from the parser's graph. */
export function wanted(url: string, parsed: Parsed): Map<string, Want> {
  const byParsed = new Map<string, Want>();
  const same = repeats(parsed.nodes);
  for (const n of parsed.nodes) {
    const kind = KINDS[n.node_type];
    if (!kind || same.has(n.key)) continue;
    const key = codeId(url, n.key);
    const name = (n.operand ? `${n.operand}.${n.name}` : n.name) || "(unnamed)";
    const words = wordsOf(name);
    byParsed.set(n.key, {
      type: kind.type,
      key,
      data: {
        code_id: key,
        repo: url,
        path: n.file,
        name,
        ...(words ? { words } : {}),
        ...(kind.type === FILE ? {} : { start: n.start, end: n.end }),
        ...(kind.kind ? { kind: kind.kind } : {}),
        ...(n.verb ? { verb: n.verb } : {}),
        ...(n.skipped ? { skipped: n.skipped } : {}),
        hash: n.hash,
      },
      out: [],
    });
  }
  // A link to or from a node that repeats another is the other's.
  for (const e of parsed.edges) {
    const source = byParsed.get(same.get(e.source) ?? e.source);
    const target = byParsed.get(same.get(e.target) ?? e.target);
    if (!source || !target || source === target) continue;
    if (LINKS.some((l) => l.edge === e.edge_type && l.source === source.type && l.targets.includes(target.type))) source.out.push(`${e.edge_type} ${target.key}`);
  }
  const out = new Map<string, Want>();
  for (const w of byParsed.values()) {
    w.out = [...new Set(w.out)].sort();
    if (w.out.length) w.links = hashOf(w.out.join("\n"));
    out.set(w.key, w);
  }
  return out;
}

/** The fields a pass keeps as the parser gives them (and `words`, from the name). */
const FIELDS = ["path", "name", "words", "start", "end", "kind", "verb", "skipped", "hash"];

export interface Plan {
  create: Want[];
  update: Array<{ have: Have; set: Record<string, string | number>; unset: string[] }>;
  remove: Have[];
  /** The nodes whose links out are not known to be what the graph holds. */
  relink: Want[];
}

/** The difference between what the index should hold and what it does. */
export function plan(want: Map<string, Want>, have: Map<string, Have>): Plan {
  const p: Plan = { create: [], update: [], remove: [], relink: [] };
  for (const w of want.values()) {
    const h = have.get(w.key);
    if (!h) {
      p.create.push(w);
      if (w.links) p.relink.push(w);
      continue;
    }
    const set: Record<string, string | number> = {};
    const unset: string[] = [];
    for (const field of FIELDS) {
      const now = w.data[field];
      const was = h.props[field];
      if (now === undefined) {
        if (was !== undefined && was !== null) unset.push(field);
      } else if (was === undefined || was === null || String(was) !== String(now)) set[field] = now;
    }
    if (Object.keys(set).length || unset.length) p.update.push({ have: h, set, unset });
    if ((w.links ?? "") !== (text(h.props["links"]) ?? "")) p.relink.push(w);
  }
  for (const h of have.values()) if (!want.has(h.key)) p.remove.push(h);
  return p;
}

export interface EdgeLink {
  source: string;
  target: string;
  edge_type: string;
}

/** The edges between `ids` and `among`, halving a read the graph cut short. */
async function edgesOf(ctx: Ctx, ids: string[], among: string[]): Promise<EdgeLink[]> {
  const { edges, truncated } = await graph<{ edges: EdgeLink[]; truncated?: boolean }>(ctx, "graph-edges", { ref_ids: ids, among });
  if (!truncated) return edges;
  if (ids.length > 1) {
    const half = Math.ceil(ids.length / 2);
    return [...(await edgesOf(ctx, ids.slice(0, half), among)), ...(await edgesOf(ctx, ids.slice(half), among))];
  }
  if (among.length > 1) {
    const half = Math.ceil(among.length / 2);
    return [...(await edgesOf(ctx, ids, among.slice(0, half))), ...(await edgesOf(ctx, ids, among.slice(half)))];
  }
  return edges;
}

/** Every edge between two of `ids`, or one of them and one of `among`, each once, read in pieces as large as the graph takes. */
export async function edgesAmong(ctx: Ctx, ids: string[], among: string[]): Promise<EdgeLink[]> {
  const out = new Map<string, EdgeLink>();
  for (const some of chunks(ids, 1000)) {
    for (const part of among.length ? chunks(among, 5000) : [[]]) {
      for (const e of await edgesOf(ctx, some, part)) out.set(`${e.source} ${e.edge_type} ${e.target}`, e);
    }
  }
  return [...out.values()];
}

const split = (link: string): [string, string] => {
  const at = link.indexOf(" ");
  return [link.slice(0, at), link.slice(at + 1)];
};

export interface Done {
  created: number;
  updated: number;
  removed: number;
  linked: number;
  unlinked: number;
}

/**
 * How many NODE writes run at once. Each is one node's own, so they do not
 * wait on each other. A link's write locks both its ends, and a node's
 * delete every link it has: side by side those deadlock in Neo4j (two
 * deleted functions that call each other), so links and deletes are
 * written one after another.
 */
export const AT_ONCE = 8;

/** Write a plan: the nodes, then the links, then each node's `links` hash. */
async function apply(ctx: Ctx, have: Map<string, Have>, p: Plan): Promise<Done> {
  const refs = new Map<string, string>();
  for (const h of have.values()) refs.set(h.key, h.ref_id);

  await pool(p.create, AT_ONCE, async (w) => {
    const made = await graph<{ ref_id: string }>(ctx, "create-node", { node_type: w.type, node_data: w.data });
    refs.set(w.key, made.ref_id);
  });
  await pool(p.update, AT_ONCE, (u) =>
    graph(ctx, "edit-node", { ref_id: u.have.ref_id, node_data: u.set, ...(u.unset.length ? { properties_to_be_deleted: u.unset } : {}) }),
  );
  // A deleted node's links go with it.
  for (const h of p.remove) {
    await graph(ctx, "delete-node", { ref_id: h.ref_id, reason: "no longer in the repository" });
    refs.delete(h.key);
  }

  // What the graph holds out of the nodes that had links: only those are read.
  const keyOf = new Map([...refs].map(([key, ref]) => [ref, key]));
  const before = new Map<string, Set<string>>();
  const had = p.relink.filter((w) => text(have.get(w.key)?.props["links"]));
  for (const w of had) before.set(w.key, new Set());
  const everyRef = [...refs.values()];
  for (const ids of chunks(had.map((w) => refs.get(w.key)!), 200)) {
    for (const among of chunks(everyRef, 5000)) {
      for (const e of await edgesOf(ctx, ids, among)) {
        const source = keyOf.get(e.source);
        const target = keyOf.get(e.target);
        if (source && target && EDGES.has(e.edge_type)) before.get(source)?.add(`${e.edge_type} ${target}`);
      }
    }
  }

  const add: Array<{ source_ref_id: string; target_ref_id: string; edge_type: string }> = [];
  const drop: typeof add = [];
  for (const w of p.relink) {
    const source = refs.get(w.key)!;
    const was = before.get(w.key) ?? new Set<string>();
    const now = new Set(w.out);
    for (const link of now) {
      if (was.has(link)) continue;
      const [edge, target] = split(link);
      add.push({ source_ref_id: source, target_ref_id: refs.get(target)!, edge_type: edge });
    }
    for (const link of was) {
      if (now.has(link)) continue;
      const [edge, target] = split(link);
      drop.push({ source_ref_id: source, target_ref_id: refs.get(target)!, edge_type: edge });
    }
  }
  for (const e of drop) await graph(ctx, "delete-edge", e);
  for (const triplets of chunks(add, 200)) {
    const out = await graph<{ failed: number; results: Array<{ error?: string }> }>(ctx, "create-batch-triplet", { triplets });
    if (out.failed) throw new Error(`${out.failed} of ${triplets.length} links were not written: ${out.results.find((r) => r.error)?.error ?? "no reason given"}`);
  }

  // Last, and only now: a node whose `links` is its hash has every one of them.
  await pool(p.relink, AT_ONCE, (w) =>
    graph(ctx, "edit-node", { ref_id: refs.get(w.key)!, ...(w.links ? { node_data: { links: w.links } } : { properties_to_be_deleted: ["links"] }) }),
  );

  return { created: p.create.length, updated: p.update.length, removed: p.remove.length, linked: add.length, unlinked: drop.length };
}

export interface Ingested {
  url: string;
  commit?: string;
  indexed: boolean;
  /** Why not, when not: nothing to do, or what went wrong. */
  why?: string;
  problem?: string;
  nodes?: number;
  links?: number;
  changes?: Done;
  /** Files the parser left out as too large or unreadable. */
  skipped?: string[];
  seconds?: number;
}

/**
 * The most a pass parses, in bytes: the files of a checkout that are not
 * left out, each under the largest file parsed. The parser holds the whole
 * repository's graph at once, and strut reads it as one string, so a
 * repository far over this (an operating system's source) would take the
 * server's memory. Measured (stakgraph v0.4.425, 2026-12-08): strut's 31 MB
 * parsed in 111 s and took 0.80 GB at its peak; hive's 45 MB, 207 s and
 * 1.06 GB. About 19 MB of memory for each MB of files, so this is about
 * 2 GB.
 */
export const MAX_REPO_SIZE = 100_000_000;

/**
 * Bring one repository's index up to its head. Nothing to do when it is
 * there already, or when its index is not turned on. A pass that fails is
 * recorded on the repository's `CodeIndex` with the commit it failed on,
 * and answered, not thrown: the check goes on to the next repository, and
 * this one waits for its head to move. A repository over `max_repo_size`
 * fails so, before the parser is run.
 */
export async function ingest(ctx: Ctx, cfg: { url: string; exclude?: string[]; max_file_size?: number; max_repo_size?: number; again?: boolean }): Promise<Ingested> {
  const started = Date.now();
  const url = cfg.url;
  const repo = (await repositories(ctx)).find((r) => r.url === url);
  if (!repo) throw new Error(`${url} is not one of the box's repositories`);
  const index = (await indexes(ctx)).get(url);
  if (!index?.indexing) return { url, indexed: false, why: "its index is not turned on" };
  if (!repo.head) return { url, indexed: false, why: "its head is not known yet" };
  if (!cfg.again && index.commit === repo.head) return { url, commit: repo.head, indexed: false, why: "already indexed at this commit" };
  const exclude = cfg.exclude ?? EXCLUDE;
  const maxFileSize = cfg.max_file_size ?? MAX_FILE_SIZE;
  const maxRepoSize = cfg.max_repo_size ?? MAX_REPO_SIZE;
  try {
    const checkout = await strut<{ path: string }>(ctx, "git/checkout", { repo: url, ref: repo.head });
    const files = await filesOf(ctx, checkout.path);
    const size = files && parsedSize(files, exclude, maxFileSize);
    if (size !== undefined && size > maxRepoSize) throw new Error(`too large to index: ${sizeText(size)} of files, over the ${sizeText(maxRepoSize)} limit`);
    const parsed = await parse(ctx, checkout.path, { exclude, maxFileSize });
    const want = wanted(url, parsed);
    const have = await held(ctx, url);
    const changes = await apply(ctx, have, plan(want, have));
    let links = 0;
    for (const w of want.values()) links += w.out.length;
    const bytes = files && sizeOf(files, [...want.values()].filter((w) => w.type === FILE).map((w) => String(w.data["path"])));
    await record(
      ctx,
      url,
      index,
      { commit: repo.head, at: new Date().toISOString(), node_count: want.size, link_count: links, ...(bytes === undefined ? {} : { bytes }) },
      index?.failed ? ["failed", "problem"] : [],
    );
    const skipped = [...want.values()].filter((w) => w.data["skipped"]).map((w) => String(w.data["path"]));
    return { url, commit: repo.head, indexed: true, nodes: want.size, links, changes, ...(skipped.length ? { skipped } : {}), seconds: Math.round((Date.now() - started) / 1000) };
  } catch (err) {
    const problem = said(err).replace(/\s+/g, " ").trim().slice(0, 900);
    try {
      await record(ctx, url, index, { failed: repo.head, problem }, []);
    } catch {
      // The pass's own failure is what is answered.
    }
    return { url, commit: repo.head, indexed: false, problem };
  }
}

/**
 * A checkout's files and their sizes in bytes, from git's own listing
 * (`git ls-tree -r -l HEAD`), by path. A submodule, which has no size, is
 * not one. Unknown when git cannot say.
 */
async function filesOf(ctx: Ctx, cwd: string): Promise<Map<string, number> | undefined> {
  const shell = ctx.services?.shell;
  if (!shell) return undefined;
  try {
    // -z: a path as it is, never quoted.
    const out = await shell({ cmd: "git", args: ["ls-tree", "-r", "-l", "-z", "HEAD"], cwd, timeoutMs: 60_000, maxOutputChars: 2 ** 28 });
    if (out.code !== 0 || out.truncated) return undefined;
    return filesIn(out.stdout);
  } catch {
    return undefined;
  }
}

/** `git ls-tree -r -l -z`'s entries, `<mode> <type> <object> <size>\t<path>`, as each file's size by path. */
export function filesIn(listing: string): Map<string, number> {
  const files = new Map<string, number>();
  for (const entry of listing.split("\0")) {
    const tab = entry.indexOf("\t");
    if (tab < 0) continue;
    const [, type, , size] = entry.slice(0, tab).trim().split(/\s+/);
    const bytes = Number(size);
    if (type === "blob" && Number.isFinite(bytes)) files.set(entry.slice(tab + 1), bytes);
  }
  return files;
}

/** A glob as the parser's `--exclude` reads it: `**` any number of directories, `*` and `?` within one. */
export function globRe(glob: string): RegExp {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]!;
    if (glob.startsWith("**/", i)) {
      re += "(?:.*/)?";
      i += 2;
    } else if (glob.startsWith("/**", i) && i + 3 === glob.length) {
      re += "(?:/.*)?";
      i += 2;
    } else if (glob.startsWith("**", i)) {
      re += ".*";
      i += 1;
    } else if (c === "*") re += "[^/]*";
    else if (c === "?") re += "[^/]";
    else re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}

/** The bytes a pass would parse: every file not left out and under the largest file parsed. */
export function parsedSize(files: Map<string, number>, exclude: string[], maxFileSize: number): number {
  const out = exclude.map(globRe);
  let bytes = 0;
  for (const [path, size] of files) if (size <= maxFileSize && !out.some((re) => re.test(path))) bytes += size;
  return bytes;
}

/** The size of the files indexed, in bytes: what describing them would hand to a model. */
function sizeOf(files: Map<string, number>, paths: string[]): number {
  let bytes = 0;
  for (const path of paths) bytes += files.get(path) ?? 0;
  return bytes;
}

/** A size as a person reads it: megabytes, or kilobytes under one. */
const sizeText = (bytes: number) =>
  bytes >= 1_000_000 ? `${Math.round(bytes / 1_000_000).toLocaleString("en-US")} MB` : `${Math.max(1, Math.round(bytes / 1_000)).toLocaleString("en-US")} KB`;

/**
 * Take a repository's index out of the graph: every node, and how far it
 * had come. For a repository that left the box its `CodeIndex` goes too;
 * for one still here whose index was turned off it stays, with what a
 * person set on it.
 */
export async function forget(ctx: Ctx, url: string): Promise<{ url: string; removed: number }> {
  const have = [...(await held(ctx, url)).values()];
  const index = (await indexes(ctx)).get(url);
  const stays = (await repositories(ctx)).some((r) => r.url === url);
  const reason = stays ? "its index was turned off" : "its repository left the box";
  for (const h of have) await graph(ctx, "delete-node", { ref_id: h.ref_id, reason });
  if (index && stays) {
    const unset = PROGRESS.filter((k) => index[keyOf(k)] !== undefined);
    if (unset.length) await record(ctx, url, index, {}, unset);
  } else if (index) await graph(ctx, "delete-node", { ref_id: index.ref_id, reason });
  return { url, removed: have.length };
}

/** `Index`'s name for a `CodeIndex` attribute. */
const keyOf = (attribute: string): keyof Index => (attribute === "node_count" ? "nodes" : attribute === "link_count" ? "links" : (attribute as keyof Index));

/**
 * What `check` has to do: the repositories a person turned the index on
 * for whose head it is not at, for `ingest` (each with a head, not indexed
 * at it, and not already failed at it), and the ones not turned on that
 * still hold an index, for `forget`. With some waiting and no parser on
 * this server, none to ingest, and why.
 */
export async function pending(ctx: Ctx): Promise<{ ingest: string[]; forget: string[]; waiting?: number; problem?: string }> {
  const repos = await repositories(ctx);
  if (!repos.length) return { ingest: [], forget: [] };
  const index = await indexes(ctx);
  const forget = repos
    .filter((r) => {
      const i = index.get(r.url);
      return i && !i.indexing && (i.commit || i.failed);
    })
    .map((r) => r.url)
    .sort();
  const todo = repos
    .filter((r) => {
      const i = index.get(r.url);
      return i?.indexing && r.head && i.commit !== r.head && i.failed !== r.head;
    })
    .map((r) => r.url);
  if (!todo.length) return { ingest: [], forget };
  const problem = await parserProblem(ctx);
  if (problem) return { ingest: [], forget, waiting: todo.length, problem };
  return { ingest: todo.sort(), forget };
}

// ── a person's settings ───────────────────────────────────────────────────

/** One repository's index as a person sees it, and what they set on it. */
export interface Status {
  url: string;
  /** It is documented, its code indexed, described as it changes, and its features mapped: each off until a person turns it on. */
  document: boolean;
  index: boolean;
  describe: boolean;
  features: boolean;
  /** The commit its Concept's files were read at. */
  documented?: string;
  commit?: string;
  at?: string;
  nodes?: number;
  links?: number;
  failed?: string;
  problem?: string;
  /** The commit its descriptions are of. */
  described?: string;
  bytes?: number;
  /** How many files its index holds: what describing them costs goes by. */
  files?: number;
  spent?: number;
  /** How many feature Concepts it has, once they are listed. */
  feature_count?: number;
  /** The time of the newest change its features were sorted from. */
  swept?: string;
  /** Changes still to read. */
  changes_left?: number;
  /** What its features have cost, in dollars. */
  features_spent?: number;
  /** A person's choices for its first list: how many days back it reads, and fewer or more features than its size gives. */
  lookback_days?: number;
  feature_detail?: string;
}

export const statusOf = (url: string, i: Index | undefined): Status => {
  const {
    ref_id: _ref,
    repo: _repo,
    document,
    documentInputs: _inputs,
    documentText: _text,
    indexing,
    describe,
    describing: _run,
    features,
    sweptIds: _ids,
    sweptHead: _head,
    themes: _themes,
    featureText,
    featureFiles: _files,
    changesLeft,
    featuresSpent,
    lookbackDays,
    featureDetail,
    ...rest
  } = i ?? ({ ref_id: "", repo: url } as Index);
  return {
    url,
    document: document === true,
    index: indexing === true,
    describe: indexing === true && describe === true,
    features: indexing === true && features === true,
    ...rest,
    // Listed once the first list set where the sweep reads from.
    ...(rest.swept ? { feature_count: featureText?.length ?? 0 } : {}),
    ...(changesLeft ? { changes_left: changesLeft } : {}),
    ...(featuresSpent ? { features_spent: featuresSpent } : {}),
    ...(lookbackDays !== undefined ? { lookback_days: lookbackDays } : {}),
    ...(featureDetail ? { feature_detail: featureDetail } : {}),
  };
};

/** Each of the box's repositories' index, or the ones named. */
export async function statuses(ctx: Ctx, urls?: string[]): Promise<Status[]> {
  const index = await indexes(ctx);
  const repos = (await repositories(ctx)).map((r) => r.url).filter((u) => !urls?.length || urls.includes(u));
  return Promise.all(repos.sort().map((url) => withFiles(ctx, statusOf(url, index.get(url)))));
}

/** A status with how many files its index holds, counted in the graph, once it holds some. */
export async function withFiles(ctx: Ctx, s: Status): Promise<Status> {
  if (!s.commit) return s;
  const { total } = await graph<{ total?: number }>(ctx, "find", { node_type: FILE, where: { repo: s.url }, limit: 1, count: true });
  return typeof total === "number" ? { ...s, files: total } : s;
}

/**
 * Turn a repository's Concept, its index, its descriptions or its features
 * on or off. Each is off until a person turns it on. Its Concept is written
 * by the scheduled `document`, which spends on a model, and kept as its docs
 * change; turned off, it is no longer written and stays as it is. An index
 * turned on is built by the next `check`; turned off, the next `check`
 * takes it out of the graph, and its descriptions and features go off with
 * it. Descriptions are written by the scheduled `describe`, and features
 * by the scheduled `features`, both of which spend on a model. Features
 * need the index, and turn the Concept on with them: they sit under it.
 * Turned on, the next `features` run sweeps the repository, whether or not
 * its head moved; turned off, its features stay as they are. How far back
 * its first list reads (`lookback_days`) and how detailed it is
 * (`feature_detail`: `fewer` or `more` features than its size gives) are a
 * person's too, read only when its features are first listed; `null` puts
 * one back to the default.
 */
export async function settings(
  ctx: Ctx,
  cfg: { repository: string; document?: boolean; index?: boolean; describe?: boolean; features?: boolean; lookback_days?: number | null; feature_detail?: string | null },
): Promise<Status> {
  const url = cfg.repository;
  if (!(await repositories(ctx)).some((r) => r.url === url)) throw new Error(`${url} is not one of the box's repositories`);
  const index = (await indexes(ctx)).get(url);
  const indexing = cfg.index ?? index?.indexing === true;
  if (!indexing && cfg.describe) throw new Error("its code is not indexed: turn its index on to describe it");
  if (!indexing && cfg.features) throw new Error("its code is not indexed: turn its index on to map its features");
  const describe = indexing ? cfg.describe ?? index?.describe === true : false;
  const features = indexing ? cfg.features ?? index?.features === true : false;
  // Features sit under the repository's Concept: turning them on turns it on.
  const document = cfg.features ? true : cfg.document ?? index?.document === true;
  const set: Record<string, boolean | number | string> = {};
  const unset: string[] = [];
  for (const [field, now, was] of [
    ["lookback_days", cfg.lookback_days, index?.lookbackDays],
    ["feature_detail", cfg.feature_detail, index?.featureDetail],
  ] as const) {
    if (now === undefined || now === was) continue;
    if (now === null) {
      if (was !== undefined) unset.push(field);
    } else set[field] = now;
  }
  for (const [field, now, was] of [
    ["document", document, index?.document === true],
    ["indexing", indexing, index?.indexing === true],
    ["describe", describe, index?.describe === true],
    ["features", features, index?.features === true],
  ] as const) {
    if (now === was) continue;
    if (now) set[field] = true;
    else unset.push(field);
  }
  // Turned on: the next run sweeps, whether or not the head moved since the last sweep.
  if (features && index?.features !== true && index?.sweptHead) unset.push("swept_head");
  if (!index && !Object.keys(set).length) return statusOf(url, undefined);
  if (Object.keys(set).length || unset.length) await record(ctx, url, index, set, unset);
  return withFiles(ctx, statusOf(url, (await indexes(ctx)).get(url)));
}
