/**
 * A repository's features: a Concept for each thing people can do with it,
 * under the repository's own Concept, kept as its pull requests merge.
 * Ported from stakgraph's `mcp/src/lab/concepts` sweep (bootstrap, then the
 * chronological sweep, one change at a time).
 *
 * Once, a first list: an agent explores a checkout of the repository,
 * starting from what the index knows of it (its Concept, its files and their
 * descriptions, its endpoints and pages), and names its features and the
 * main files of each. That sets where the sweep starts reading,
 * `lookback_days` back. A person may choose, for that first pass, how far
 * back (`lookback_days`) and how many features to aim for
 * (`feature_detail`). From then on each merged
 * pull request and each commit made straight to the default branch is read
 * from GitHub, oldest first, one at a time, and one call says which
 * features it belongs to, which it starts, and which it changes the
 * description of. Each change becomes a `CodeChange`. At the end of each
 * sweep, each feature a change touched gets its write-up (`docs`) written
 * again from its history, and every link of the repository's features and
 * changes to its files is put right: a feature's `MODIFIES` to each
 * `CodeFile`, weighted by `importance`, as stakgraph's `linkConceptsToFiles`
 * weighs it.
 *
 * The model is called only from strut's steps, in the workflows (`agent` for
 * the first list, `llm` for the rest): this package's steps stand either
 * side of each, one building the prompt and one reading the answer. What the model is told is in Concepts (`Finding
 * Features`, `Sorting Changes`, `Feature Docs`), read by the workflows and
 * handed in.
 *
 * What a sweep keeps is on the repository's `CodeIndex`: where it has read
 * to (`swept`, and `swept_ids` at exactly that time), the changes found and
 * not read yet (`changes_left`), the head at the last sweep that left
 * nothing (`swept_head`), the last themes, what it cost, and each feature
 * as it was last written (`feature_text`, `<name>@<hash of its text>`): a
 * feature whose text is not that was edited by someone, and is left alone.
 * The hash is kept there, as Document keeps its own, and not on the
 * Concept: strut reads a Concept's `unique_source_id` as the file its text
 * comes from, and then refuses to change it at all.
 *
 * A feature is named `<Feature> (owner/repo)`: a Concept's name is its
 * identity across the whole graph, so a bare "Jobs" would land on another
 * Concept, and two repositories' "Authentication" would be one. A name that
 * is someone else's Concept already is never taken over.
 */
import { all, chunks, codeId, edgesAmong, ENDPOINT, FILE, graph, indexes, PAGE, record, repositories, text, type Ctx, type Found, type Index } from "./_graph.js";
import { conceptName, concepts, line, textChange, textOf } from "./_document.js";
import { changesSince, changeText, github, githubRepo, iso, type Change } from "./_github.js";

export const CHANGE = "CodeChange";
const CONCEPT = "Concept";
const PARENT_OF = "PARENT_OF";
const TOUCHES = "TOUCHES";
const MODIFIES = "MODIFIES";

/** How far back the first sweep reads, in days. */
export const LOOKBACK_DAYS = 10;
/** The most changes one run reads: the rest wait for the next. */
export const MAX_CHANGES = 50;
/** Upkeep a title is passed by for, with no model call: stakgraph's patterns, case-blind. */
export const SKIP = ["^bump", "^chore:", "dependabot", "^docs:", "typo", "^ci:"];
/** How many themes are kept: the last ones. */
export const MAX_THEMES = 100;
/** The most of what the index knows a first list's prompt hands the agent, in characters: a start, since it has the checkout. */
const MAX_HINT_CHARS = 40_000;

// ── names, sizes and stamps ───────────────────────────────────────────────

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A feature's Concept's name: `<Feature> (owner/repo)`, whether or not the model added the repository itself. */
export function featureName(name: string, repository: string): string {
  const bare = line(name).replace(new RegExp(`\\s*\\(${escape(repository)}\\)$`, "i"), "").trim();
  return bare ? `${bare} (${repository})` : "";
}

/** The name as the model sees it, without the repository. */
export const bareName = (name: string, repository: string) => (name.endsWith(` (${repository})`) ? name.slice(0, -(repository.length + 3)) : name);

/** How many features a first list aims for, fewest first: stakgraph's three, with one more either side. */
const AIMS = [
  { min: 1, max: 3 },
  { min: 2, max: 5 },
  { min: 4, max: 10 },
  { min: 6, max: 15 },
  { min: 10, max: 25 },
];

/** A person's choice of how detailed a first list is: fewer or more features than the repository's size alone gives. */
export const DETAILS = ["fewer", "more"] as const;
export type Detail = (typeof DETAILS)[number];

/** How many features to aim for, by how many files the index holds (stakgraph's `classifyRepo`), one step fewer or more when a person chose so. */
export function sizeOf(files: number, detail?: string): { size: string; min: number; max: number } {
  const size = files <= 30 ? "small" : files <= 200 ? "medium" : "large";
  const step = detail === "fewer" ? -1 : detail === "more" ? 1 : 0;
  return { size, ...AIMS[{ small: 1, medium: 2, large: 3 }[size] + step]! };
}

/** `feature_text`'s entries, `<name>@<hash>`, as each feature's hash by name. */
export function stamps(list: string[] | undefined): Map<string, string> {
  const out = new Map<string, string>();
  for (const entry of list ?? []) {
    const at = entry.lastIndexOf("@");
    if (at > 0) out.set(entry.slice(0, at), entry.slice(at + 1));
  }
  return out;
}

/** `feature_files`' entries, `<name>@<path>`, as each feature's paths, by name: each entry read against the names it may start with. */
export function firstLists(list: string[] | undefined, names: string[]): Map<string, Set<string>> {
  const longest = [...names].sort((a, b) => b.length - a.length);
  const out = new Map<string, Set<string>>();
  for (const entry of list ?? []) {
    const name = longest.find((n) => entry.startsWith(`${n}@`));
    if (name) (out.get(name) ?? out.set(name, new Set()).get(name)!).add(entry.slice(name.length + 1));
  }
  return out;
}

/** Short ids for the model, one per name: the name as a slug, made unique. */
export function idsOf(names: string[]): string[] {
  const used = new Set<string>();
  return names.map((name) => {
    const slug =
      name
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, "-")
        .replace(/^-|-$/g, "") || "feature";
    let id = slug;
    for (let n = 2; used.has(id); n++) id = `${slug}-${n}`;
    used.add(id);
    return id;
  });
}

/** What a model call cost, in dollars, from the llm step's answer. */
const costOf = (answer: unknown): number => {
  const cost = (answer as { cost?: unknown } | undefined)?.cost;
  return typeof cost === "number" && Number.isFinite(cost) && cost > 0 ? cost : 0;
};

/** A run's cost added to what the repository's features have cost. */
const spent = (index: Index | undefined, cost: number): Record<string, number> => (cost > 0 ? { features_spent: round((index?.featuresSpent ?? 0) + cost) } : {});

const round = (n: number) => Math.round(n * 10000) / 10000;

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && !!x) : []);

// ── where the sweep has read to ───────────────────────────────────────────

export interface Checkpoint {
  swept?: string;
  ids: string[];
}

const checkpointOf = (index: Index | undefined): Checkpoint => ({ ...(index?.swept ? { swept: index.swept } : {}), ids: index?.sweptIds ?? [] });

/** The change was read: it is before the checkpoint, or at it and among those read there. */
export function isRead(cp: Checkpoint, c: { at: string; id: string }): boolean {
  if (!cp.swept) return false;
  const at = Date.parse(c.at);
  const swept = Date.parse(cp.swept);
  return at < swept || (at === swept && cp.ids.includes(c.id));
}

/** The checkpoint once a change is read. */
export function advance(cp: Checkpoint, c: { at: string; id: string }): { swept: string; ids: string[] } {
  if (!cp.swept || Date.parse(c.at) > Date.parse(cp.swept)) return { swept: iso(c.at), ids: [c.id] };
  if (Date.parse(c.at) === Date.parse(cp.swept)) return { swept: cp.swept, ids: cp.ids.includes(c.id) ? cp.ids : [...cp.ids, c.id] };
  return { swept: cp.swept, ids: cp.ids };
}

/** The last themes, with a change's own last, each once. */
export function withThemes(have: string[], add: string[], most = MAX_THEMES): string[] {
  const fresh = [...new Set(add.map(line).filter(Boolean))];
  return [...have.filter((t) => !fresh.includes(t)), ...fresh].slice(-most);
}

/** The upkeep pattern a title matches, when it matches one. */
export function upkeep(title: string, patterns: string[] = SKIP): string | undefined {
  return patterns.find((p) => {
    try {
      return new RegExp(p, "i").test(title);
    } catch {
      return false;
    }
  });
}

// ── the graph ─────────────────────────────────────────────────────────────

/** One of a repository's features, as the graph holds it. */
export interface Feature {
  name: string;
  ref_id: string;
  description: string;
  /** Its write-up. */
  docs: string;
  /** Its text is as the sweep last wrote it: not someone's edit. */
  ours: boolean;
}

/** The repository's features that are still in the graph, in the order they were made. */
async function featuresOf(ctx: Ctx, index: Index | undefined): Promise<Feature[]> {
  const stamp = stamps(index?.featureText);
  if (!stamp.size) return [];
  const pages = await concepts(ctx, [...stamp.keys()]);
  return [...stamp].flatMap(([name, hash]) => {
    const page = pages.get(name);
    return page ? [{ name, ref_id: page.ref_id, description: text(page.properties["description"]) ?? "", docs: text(page.properties["docs"]) ?? "", ours: textOf(page) === hash }] : [];
  });
}

/** Each path's `CodeFile` in the repository's index, by path. A path the index does not hold is not there. */
async function filesAt(ctx: Ctx, url: string, paths: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const some of chunks([...new Set(paths)], 500)) {
    for (const n of await all(ctx, FILE, { repo: url, path: { in: some } })) {
      const path = text(n.properties["path"]);
      if (path) out.set(path, n.ref_id);
    }
  }
  return out;
}

interface Triplet {
  source_ref_id: string;
  target_ref_id: string;
  edge_type: string;
  edge_data?: Record<string, unknown>;
  create_schema_if_missing?: boolean;
}

async function link(ctx: Ctx, triplets: Triplet[]): Promise<void> {
  for (const some of chunks(triplets, 200)) {
    const out = await graph<{ failed: number; results: Array<{ error?: string }> }>(ctx, "create-batch-triplet", { triplets: some });
    if (out.failed) throw new Error(`${out.failed} of ${some.length} links were not written: ${out.results.find((r) => r.error)?.error ?? "no reason given"}`);
  }
}

/**
 * A feature's Concept, made and put under the repository's Concept. "taken"
 * when a Concept of that name is there already and is not one of the
 * repository's features: it is someone else's, and stays as it is.
 */
async function makeFeature(ctx: Ctx, parent: string, name: string, description: string, docs?: string): Promise<string | "taken"> {
  const made = await graph<{ ref_id: string; status?: string }>(ctx, "create-node", { node_type: CONCEPT, node_data: { name, description, ...(docs ? { docs } : {}) } });
  if (made.status === "Warning") return "taken";
  await graph(ctx, "create-triplet", { source_ref_id: parent, target_ref_id: made.ref_id, edge_type: PARENT_OF });
  return made.ref_id;
}

/** `feature_text` as it is now: each feature still in the graph, with its new hash where it was written. */
async function stampsNow(ctx: Ctx, before: Map<string, string>, kept: string[], written: string[]): Promise<string[]> {
  const pages = await concepts(ctx, written);
  const now = new Map(written.flatMap((name) => (pages.get(name) ? [[name, textOf(pages.get(name)!)] as const] : [])));
  return [...new Set([...kept, ...written])].flatMap((name) => {
    const hash = now.get(name) ?? before.get(name);
    return hash ? [`${name}@${hash}`] : [];
  });
}

const same = (a: string[] | undefined, b: string[]) => (a ?? []).length === b.length && (a ?? []).every((x, i) => x === b[i]);

// ── which repository a run takes ──────────────────────────────────────────

export interface Due {
  url?: string;
  index?: Index;
  head?: string;
  why?: string;
}

/**
 * The repository a run takes: the one named (a person's run), or the first
 * by address whose features a person turned on, that is indexed and on
 * GitHub, whose Concept (`owner/repo`, Document's) exists, and whose head
 * moved since its last sweep or that has changes left. None when nothing
 * is due: such a run reads nothing from GitHub and asks no model.
 */
export async function due(ctx: Ctx, url?: string): Promise<Due> {
  const all = await indexes(ctx);
  const heads = new Map((await repositories(ctx)).map((r) => [r.url, r.head]));
  if (url) {
    if (!heads.has(url)) throw new Error(`${url} is not one of the box's repositories`);
    const index = all.get(url);
    if (!githubRepo(url)) return { why: "only GitHub repositories for now" };
    if (!index?.commit) return { why: "its code is not indexed yet" };
    const name = conceptName(url);
    if (!(await concepts(ctx, [name])).has(name)) return { why: `its Concept, ${name}, is not written yet: Document writes it` };
    return { url, index, ...(heads.get(url) ? { head: heads.get(url) } : {}) };
  }
  const waiting = [...all.values()]
    .filter((i) => i.features && i.indexing && i.commit && heads.has(i.repo) && githubRepo(i.repo) && (i.changesLeft || heads.get(i.repo) !== i.sweptHead))
    .sort((a, b) => a.repo.localeCompare(b.repo));
  if (!waiting.length) return { why: "no repository is due" };
  const pages = await concepts(ctx, waiting.map((i) => conceptName(i.repo)));
  const next = waiting.find((i) => pages.has(conceptName(i.repo)));
  if (!next) return { why: "no repository is due: those turned on wait for Document to write their Concept" };
  return { url: next.repo, index: next, ...(heads.get(next.repo) ? { head: heads.get(next.repo) } : {}) };
}

// ── the first list ────────────────────────────────────────────────────────

/** What the agent is told when the Concept that says how is not there to read. */
const LIST_FALLBACK =
  "Explore the repository in your working directory and name its features: the distinct things people can do with it, broad rather than granular. For each, `name` (what it does for people, no technology names), `description` (one or two sentences), `docs` (short markdown: an overview, its core files, its main parts) and `files` (its core source files, relative to the repository's root).";

interface Listed {
  path: string;
  name?: string;
  verb?: string;
  description?: string;
}

/**
 * The prompt of a first list's agent: the repository, how many features to
 * aim for, its Concept, and what its index knows as a start: its files with
 * their descriptions, its endpoints and its pages, or their paths alone when
 * that is too long, or as many as fit, saying how many more the checkout
 * holds.
 */
export function listPromptFor(o: { repository: string; url: string; detail?: string; concept: { description?: string; docs?: string }; files: Listed[]; endpoints: Listed[]; pages: Listed[] }): string {
  const { size, min, max } = sizeOf(o.files.length, o.detail);
  const byPath = (a: Listed, b: Listed) => a.path.localeCompare(b.path) || (a.name ?? "").localeCompare(b.name ?? "");
  const entry = (x: Listed, described: boolean) =>
    `${[x.verb, x.name].filter(Boolean).join(" ")}${x.name ? ` (${x.path})` : x.path}${described && x.description ? ` — ${x.description}` : ""}`;
  const head = [
    `Repository: ${o.repository} (${o.url})`,
    "Your working directory is a checkout of it, at the head of its default branch.",
    `It is a ${size} repository: ${o.files.length} files in its code index. Aim for ${min} to ${max} features${o.detail ? ` (${o.detail} than its size alone would give, as a person chose)` : ""}.`,
    "",
    "Its Concept:",
    "<concept>",
    [o.concept.description, o.concept.docs].filter(Boolean).join("\n\n") || "(none)",
    "</concept>",
    "",
    "What its code index knows, as a start: the checkout holds all of it.",
  ];
  const tail = ["", "List the repository's features: for each, `name`, `description`, `docs` and `files`, each file's path relative to the repository's root."];
  const sections = (described: boolean) =>
    (
      [
        ["files", described ? "Its files, each with what it does where the index says:" : "Its files:", o.files],
        ["endpoints", "Its endpoints:", o.endpoints],
        ["pages", "Its pages:", o.pages],
      ] as const
    )
      .filter(([, , items]) => items.length)
      .map(([tag, title, items]) => ({ tag, title, lines: [...items].sort(byPath).map((x) => entry(x, described)) }));
  const render = (secs: Array<{ tag: string; title: string; lines: string[] }>, room = Infinity) => {
    const out: string[] = [];
    let left = room;
    for (const sec of secs) {
      // Its own lines first: the title, the tags, and the count of what it leaves out.
      left -= sec.title.length + 2 * sec.tag.length + 60;
      const kept: string[] = [];
      for (const l of sec.lines) {
        if (left < l.length + 1) break;
        kept.push(l);
        left -= l.length + 1;
      }
      const more = sec.lines.length - kept.length;
      out.push("", sec.title, `<${sec.tag}>`, ...kept, ...(more ? [`(and ${more} more: the checkout holds them)`] : []), `</${sec.tag}>`);
    }
    return out;
  };
  const room = MAX_HINT_CHARS - [...head, ...tail].join("\n").length - 2;
  const fits = (lines: string[]) => lines.join("\n").length <= room;
  const described = render(sections(true));
  const bare = fits(described) ? described : render(sections(false));
  return [...head, ...(fits(bare) ? bare : render(sections(false), room)), ...tail].join("\n");
}

/** One first list a call makes. */
export interface ListAsked {
  url: string;
  head?: string;
}

export interface ListPrepared {
  url?: string;
  /** What the first list's agent is told: the Concept's words. */
  system: string;
  /** The first list's prompt, or none. */
  prompts: string[];
  /** Which repository it lists, beside it. */
  asked?: ListAsked;
  /** The repository to sweep with no list first: its features are listed already. */
  sweep: string[];
  why?: string;
}

/**
 * The `features` workflow's first step: which repository this run takes, and
 * whether it needs its first list. A repository is listed once: when no
 * sweep has read it yet (no `swept`). Listed already, it goes straight to
 * the sweep.
 */
export async function listPrompt(ctx: Ctx, cfg: { url?: string; instructions?: string }): Promise<ListPrepared> {
  const system = cfg.instructions?.trim() || LIST_FALLBACK;
  const d = await due(ctx, cfg.url);
  if (!d.url) return { system, prompts: [], sweep: [], ...(d.why ? { why: d.why } : {}) };
  if (d.index?.swept) return { url: d.url, system, prompts: [], sweep: [d.url] };
  const repository = conceptName(d.url);
  const page = (await concepts(ctx, [repository])).get(repository);
  const listed = (n: Found): Listed => ({
    path: text(n.properties["path"]) ?? "",
    ...(text(n.properties["description"]) ? { description: text(n.properties["description"]) } : {}),
  });
  const named = (n: Found): Listed => ({ ...listed(n), name: text(n.properties["name"]) ?? "", ...(text(n.properties["verb"]) ? { verb: text(n.properties["verb"]) } : {}) });
  const [files, endpoints, pages] = await Promise.all([all(ctx, FILE, { repo: d.url }), all(ctx, ENDPOINT, { repo: d.url }), all(ctx, PAGE, { repo: d.url })]);
  const prompt = listPromptFor({
    repository,
    url: d.url,
    ...(d.index?.featureDetail ? { detail: d.index.featureDetail } : {}),
    concept: { description: text(page?.properties["description"]), docs: text(page?.properties["docs"]) },
    files: files.map(listed),
    endpoints: endpoints.map(named),
    pages: pages.map(named),
  });
  return { url: d.url, system, prompts: [prompt], asked: { url: d.url, ...(d.head ? { head: d.head } : {}) }, sweep: [] };
}

export interface Seeded {
  /** The repositories to sweep now: listed already, or just listed. */
  sweep: string[];
  /** The features listed, by name. */
  listed: string[];
  /** Names that are someone else's Concept already: left alone. */
  taken: string[];
  /** Links written from the features to the files the list named. */
  linked: number;
  /** Lists that failed, and why: tried again once the head moves. */
  failed: Array<{ url: string; why: string }>;
  cost: number;
}

/**
 * Write a first list, `{ features: [{ name, description, docs, files }] }`:
 * a Concept for each feature under the repository's Concept, linked to the
 * `CodeFile` nodes it named (by repository and path, `MODIFIES` with
 * `importance` 1; a path not in the index is passed by, and the rest are kept
 * in `feature_files` for `links`), and the checkpoint `lookback_days` back:
 * the repository's own, when a person chose one, else the workflow's. The
 * answer is the agent's (`{ object, cost }`) or the object itself. A call that did not answer lists
 * nothing and waits for the repository's head to move, so a call that
 * keeps failing does not keep spending.
 */
export async function seed(ctx: Ctx, cfg: { asked?: ListAsked; answer?: unknown; sweep?: string[]; lookback_days?: number }): Promise<Seeded> {
  const out: Seeded = { sweep: [...(cfg.sweep ?? [])], listed: [], taken: [], linked: 0, failed: [], cost: 0 };
  for (const a of cfg.asked ? [cfg.asked] : []) {
    const cost = costOf(cfg.answer);
    const answer = ((cfg.answer as { object?: unknown } | undefined)?.object ?? cfg.answer) as { features?: unknown } | undefined;
    out.cost += cost;
    const index = (await indexes(ctx)).get(a.url);
    const repository = conceptName(a.url);
    const parent = (await concepts(ctx, [repository])).get(repository);
    if (!Array.isArray(answer?.features) || !parent) {
      await record(ctx, a.url, index, { ...(a.head ? { swept_head: a.head } : {}), ...spent(index, cost) }, []);
      out.failed.push({ url: a.url, why: parent ? "the call did not answer" : `its Concept, ${repository}, is gone` });
      continue;
    }
    const refs = new Map<string, string>();
    const named = new Map<string, Set<string>>();
    for (const f of answer.features as Array<{ name?: unknown; description?: unknown; docs?: unknown; files?: unknown }>) {
      const name = featureName(String(f?.name ?? ""), repository);
      const description = line(f?.description);
      if (!name || !description) continue;
      const paths = (Array.isArray(f?.files) ? f.files : []).filter((p): p is string => typeof p === "string").map((p) => p.trim().replace(/^\.?\//, ""));
      if (!refs.has(name)) {
        const made = await makeFeature(ctx, parent.ref_id, name, description, typeof f?.docs === "string" ? f.docs.trim() : undefined);
        if (made === "taken") {
          out.taken.push(name);
          continue;
        }
        refs.set(name, made);
        out.listed.push(name);
      }
      named.set(name, new Set([...(named.get(name) ?? []), ...paths]));
    }
    // The files each feature's list named that the index holds: kept, so each link to them is written again after the index is rebuilt.
    const at = await filesAt(ctx, a.url, [...named.values()].flatMap((s) => [...s]));
    const feature_files = [...named].flatMap(([name, paths]) => [...paths].filter((p) => at.has(p)).map((p) => `${name}@${p}`));
    const feature_text = await stampsNow(ctx, new Map(), [], out.listed.filter((n) => refs.has(n)));
    const from = new Date(Date.now() - (index?.lookbackDays ?? cfg.lookback_days ?? LOOKBACK_DAYS) * 86_400_000).toISOString();
    const unset = [...(index?.sweptIds ? ["swept_ids"] : []), ...(index?.sweptHead ? ["swept_head"] : [])];
    await record(ctx, a.url, index, { swept: from, ...(feature_text.length ? { feature_text } : {}), ...(feature_files.length ? { feature_files } : {}), ...spent(index, cost) }, unset);
    out.linked += (await links(ctx, { url: a.url })).linked;
    out.sweep.push(a.url);
  }
  out.cost = Math.round(out.cost * 10000) / 10000;
  return out;
}

// ── the changes ───────────────────────────────────────────────────────────

/** A change as the sweep hands it on: with the head it was listed at, and the change before it in this run. */
export interface Swept extends Change {
  head?: string;
  after?: { at: string; id: string };
}

export interface Listing {
  url: string;
  changes: Swept[];
  /** Every change found, and those left for the next run. */
  total: number;
  left: number;
  why?: string;
}

/**
 * The changes since where the sweep has read to, oldest first, at most
 * `max_changes`: the rest wait for the next run, counted on the `CodeIndex`
 * as `changes_left` (each change read takes one off). With none, the head
 * is recorded as swept, so the schedule passes the repository by until it
 * moves.
 */
export async function changes(ctx: Ctx, cfg: { url: string; api?: string; max_changes?: number }): Promise<Listing> {
  const url = cfg.url;
  const index = (await indexes(ctx)).get(url);
  if (!index?.swept) return { url, changes: [], total: 0, left: 0, why: "its features are not listed yet" };
  const gh = await github(ctx, url, cfg.api);
  if (!gh) return { url, changes: [], total: 0, left: 0, why: "only GitHub repositories for now" };
  const head = (await repositories(ctx)).find((r) => r.url === url)?.head;
  const found = await changesSince(gh, index.swept, index.sweptIds ?? []);
  const taken = found.slice(0, cfg.max_changes ?? MAX_CHANGES);
  if (!found.length) await record(ctx, url, index, head && head !== index.sweptHead ? { swept_head: head } : {}, index.changesLeft !== undefined ? ["changes_left"] : []);
  else if (index.changesLeft !== found.length) await record(ctx, url, index, { changes_left: found.length }, []);
  return {
    url,
    changes: taken.map((c, i) => ({ ...c, ...(head ? { head } : {}), ...(i ? { after: { at: taken[i - 1]!.at, id: taken[i - 1]!.id } } : {}) })),
    total: found.length,
    left: found.length - taken.length,
  };
}

// ── one change ────────────────────────────────────────────────────────────

/** What the model is told when the Concept that says how is not there to read. */
const SORT_FALLBACK =
  "Decide which of the repository's features this change belongs to. Answer with `actions` (add, create, ignore), `existing` (the ids of the features it adds to), `create` (new features, each a `name` and a `description`), `update` (features whose description it changes: `id` and the new `description`), `themes` (short technical tags), `summary` (what the change does) and `reasoning`.";

/** The whole prompt of one change's call (stakgraph's `formatConceptContext` and `formatThemeContext`). */
export function changePromptFor(o: { instructions: string; repository: string; features: Array<{ id: string; name: string; description: string; changes: number }>; themes: string[]; change: string }): string {
  const features = o.features.length
    ? o.features.map((f) => `- **${f.name}** (\`${f.id}\`): ${f.description} [${f.changes} ${f.changes === 1 ? "change" : "changes"}]`).join("\n")
    : "No features yet.";
  const themes = o.themes.length ? `## Recent technical themes (the last ${Math.min(o.themes.length, MAX_THEMES)}, newest first)\n\n${[...o.themes].reverse().slice(0, MAX_THEMES).join(", ")}` : "## Recent technical themes\n\nNo themes yet.";
  return [
    o.instructions.trim() || SORT_FALLBACK,
    "",
    `Repository: ${o.repository}`,
    "",
    `## Current features\n\n${features}`,
    "",
    themes,
    "",
    o.change.trim(),
    "",
    "Sort this change into the repository's features. An `id` is one of the features' ids above.",
  ].join("\n");
}

export interface ChangePrepared {
  prompts: string[];
  /** The features the prompt named, each with the id it gave. */
  features: Array<{ id: string; name: string }>;
  /** Every path the change touched. */
  files: string[];
  /** The upkeep pattern its title matched: read with no call. */
  skipped?: string;
  /** Why it is not read now: read already, or the change before it was not. */
  why?: string;
}

/** Each feature's history, the `CodeChange` nodes that TOUCH it, by the feature's ref_id. */
async function changesOf(ctx: Ctx, url: string, features: string[]): Promise<Map<string, Found[]>> {
  const out = new Map<string, Found[]>();
  if (!features.length) return out;
  const wanted = new Set(features);
  const changes = new Map((await all(ctx, CHANGE, { repo: url })).map((n) => [n.ref_id, n]));
  for (const e of await edgesAmong(ctx, features, [...changes.keys()])) {
    const c = changes.get(e.source);
    if (e.edge_type === TOUCHES && c && wanted.has(e.target)) (out.get(e.target) ?? out.set(e.target, []).get(e.target)!).push(c);
  }
  return out;
}

/**
 * The `feature-change` workflow's first step: the prompt for one change.
 * Only the next change is read: one read already, or one whose change
 * before it was not read (its call failed), asks nothing, so the sweep
 * never passes a change it could not sort. A title that matches an upkeep
 * pattern is read with no call.
 */
export async function changePrompt(ctx: Ctx, cfg: { url: string; change: Swept; instructions?: string; api?: string; skip?: string[] }): Promise<ChangePrepared> {
  const none = { prompts: [], features: [], files: [] };
  const index = (await indexes(ctx)).get(cfg.url);
  const cp = checkpointOf(index);
  if (isRead(cp, cfg.change)) return { ...none, why: "read already" };
  if (cfg.change.after && !isRead(cp, cfg.change.after)) return { ...none, why: "waits: the change before it was not read" };
  const skipped = upkeep(cfg.change.title, cfg.skip ?? SKIP);
  if (skipped) return { ...none, skipped };
  const gh = await github(ctx, cfg.url, cfg.api);
  if (!gh) return { ...none, why: "only GitHub repositories for now" };
  const { text: change, files } = await changeText(gh, cfg.change);
  const repository = conceptName(cfg.url);
  const features = await featuresOf(ctx, index);
  const history = await changesOf(ctx, cfg.url, features.map((f) => f.ref_id));
  const ids = idsOf(features.map((f) => bareName(f.name, repository)));
  const prompt = changePromptFor({
    instructions: cfg.instructions ?? "",
    repository,
    features: features.map((f, i) => ({ id: ids[i]!, name: bareName(f.name, repository), description: f.description, changes: history.get(f.ref_id)?.length ?? 0 })),
    themes: index?.themes ?? [],
    change,
  });
  return { prompts: [prompt], features: features.map((f, i) => ({ id: ids[i]!, name: f.name })), files };
}

/** A model's answer for one change, as what to write. */
export interface Decision {
  /** Features it belongs to, by name. */
  touch: string[];
  /** Features it starts. */
  create: Array<{ name: string; description: string }>;
  /** Features whose description it changes. */
  update: Array<{ name: string; description: string }>;
  themes: string[];
  summary: string;
  /** What it added that matters, each `<path>: <name>, <name>`. */
  declarations: string[];
}

/**
 * Read an answer, `{ actions, existing, create, update, themes, summary,
 * reasoning, declarations? }`, against the features the prompt named. An id
 * the prompt did not give is passed by; a feature to create that has the
 * name of one there is added to instead. Undefined when it is not an answer.
 */
export function decisionOf(answer: unknown, features: Array<{ id: string; name: string }>, repository: string): Decision | undefined {
  const a = answer as { actions?: unknown; existing?: unknown; create?: unknown; update?: unknown; themes?: unknown; summary?: unknown; declarations?: unknown } | undefined;
  if (!a || typeof a !== "object" || !Array.isArray(a.actions) || typeof a.summary !== "string") return undefined;
  const byId = new Map(features.map((f) => [f.id, f.name]));
  const names = new Set(features.map((f) => f.name));
  const list = (v: unknown): any[] => (Array.isArray(v) ? v : []);
  const touch = new Set<string>();
  const create: Decision["create"] = [];
  if (a.actions.includes("add")) for (const id of list(a.existing)) if (byId.has(String(id))) touch.add(byId.get(String(id))!);
  if (a.actions.includes("create")) {
    for (const f of list(a.create)) {
      const name = featureName(String(f?.name ?? ""), repository);
      const description = line(f?.description);
      if (!name || !description) continue;
      if (names.has(name)) touch.add(name);
      else if (!create.some((c) => c.name === name)) create.push({ name, description });
    }
  }
  const update: Decision["update"] = [];
  for (const u of list(a.update)) {
    const name = byId.get(String(u?.id));
    const description = line(u?.description);
    if (name && description) update.push({ name, description });
  }
  return {
    touch: [...touch],
    create,
    update,
    themes: list(a.themes).filter((t): t is string => typeof t === "string" && !!t.trim()).map((t) => t.trim()),
    summary: a.summary.trim(),
    declarations: list(a.declarations).flatMap((d) => {
      const names = list(d?.names).filter((n): n is string => typeof n === "string" && !!n.trim());
      return typeof d?.file === "string" && names.length ? [`${d.file}: ${names.join(", ")}`] : [];
    }),
  };
}

export interface Applied {
  /** The change, `#<number>` or a sha. */
  change: string;
  /** It was read: its record written and the checkpoint moved past it. */
  read: boolean;
  why?: string;
  /** The upkeep pattern it was passed by for. */
  skipped?: string;
  touched: string[];
  created: string[];
  updated: string[];
  /** Features someone edited: their description is left as it is. */
  edited: string[];
  /** Names that are someone else's Concept already. */
  taken: string[];
  cost: number;
}

/**
 * The `feature-change` workflow's last step: write one change. Its
 * `CodeChange`, `TOUCHES` each feature it belongs to and `MODIFIES` each
 * file in the index it changed; a feature it starts, under the repository's
 * Concept; a description it changes, unless someone edited that feature.
 * Then the checkpoint moves past it, its cost is added, and once no change
 * is left the head is recorded as swept. A call that did not answer writes
 * nothing: the checkpoint stays before it, and the next run reads it again.
 */
export async function apply(ctx: Ctx, cfg: { url: string; change: Swept; features?: Array<{ id: string; name: string }>; files?: string[]; answer?: unknown; skipped?: string; why?: string }): Promise<Applied> {
  const c = cfg.change;
  const out: Applied = { change: c.id, read: false, touched: [], created: [], updated: [], edited: [], taken: [], cost: 0 };
  if (cfg.why) return { ...out, why: cfg.why };
  const index = (await indexes(ctx)).get(cfg.url);
  const cp = checkpointOf(index);
  if (isRead(cp, c)) return { ...out, why: "read already" };
  const repository = conceptName(cfg.url);
  const answer = cfg.answer;
  const decision = cfg.skipped ? undefined : decisionOf(answer, cfg.features ?? [], repository);
  if (!cfg.skipped && !decision) return { ...out, why: "the call did not answer: the sweep stops here, and the next run reads it again" };
  out.cost = costOf(answer);

  const made = await graph<{ ref_id: string }>(ctx, "create-node", {
    node_type: CHANGE,
    node_data: {
      change_id: codeId(cfg.url, `${c.kind}:${c.number ?? c.sha}`),
      repo: cfg.url,
      kind: c.kind,
      ...(c.number !== undefined ? { number: c.number } : {}),
      ...(c.sha ? { sha: c.sha } : {}),
      title: c.title || c.id,
      url: c.url,
      at: c.at,
      summary: decision?.summary || c.title || c.id,
      files: decision ? (cfg.files ?? []) : [],
      ...(decision?.declarations.length ? { declarations: decision.declarations } : {}),
      ...(decision?.themes.length ? { themes: decision.themes } : {}),
      ...(cfg.skipped ? { skipped: cfg.skipped } : {}),
      ...(out.cost ? { cost: out.cost } : {}),
    },
  });

  const set: Record<string, string | number | string[]> = {};
  if (decision) {
    const before = stamps(index?.featureText);
    const current = new Map((await featuresOf(ctx, index)).map((f) => [f.name, f]));
    const touch = new Set(decision.touch.filter((n) => current.has(n)));
    const written: string[] = [];
    const parent = decision.create.length ? (await concepts(ctx, [repository])).get(repository) : undefined;
    for (const f of decision.create) {
      if (current.has(f.name)) {
        touch.add(f.name);
        continue;
      }
      const ref = parent ? await makeFeature(ctx, parent.ref_id, f.name, f.description) : "taken";
      if (ref === "taken") {
        out.taken.push(f.name);
        continue;
      }
      current.set(f.name, { name: f.name, ref_id: ref, description: f.description, docs: "", ours: true });
      out.created.push(f.name);
      written.push(f.name);
      touch.add(f.name);
    }
    for (const u of decision.update) {
      const f = current.get(u.name);
      if (!f) continue;
      touch.add(u.name);
      if (!f.ours) {
        out.edited.push(u.name);
        continue;
      }
      if (u.description === f.description) continue;
      await graph(ctx, "edit-node", { ref_id: f.ref_id, node_data: { description: u.description } });
      out.updated.push(u.name);
      written.push(u.name);
    }
    out.touched = [...touch];
    const files = await filesAt(ctx, cfg.url, cfg.files ?? []);
    await link(ctx, [
      ...out.touched.map((name) => ({ source_ref_id: made.ref_id, target_ref_id: current.get(name)!.ref_id, edge_type: TOUCHES })),
      ...[...files.values()].map((file) => ({ source_ref_id: made.ref_id, target_ref_id: file, edge_type: MODIFIES })),
    ]);
    const feature_text = await stampsNow(ctx, before, [...current.keys()], written);
    if (!same(index?.featureText, feature_text)) set["feature_text"] = feature_text;
    const themes = withThemes(index?.themes ?? [], decision.themes);
    if (!same(index?.themes, themes)) set["themes"] = themes;
  }

  const next = advance(cp, c);
  set["swept"] = next.swept;
  set["swept_ids"] = next.ids;
  Object.assign(set, spent(index, out.cost));
  const left = Math.max(0, (index?.changesLeft ?? 1) - 1);
  const unset: string[] = [];
  if (left) set["changes_left"] = left;
  else {
    if (index?.changesLeft !== undefined) unset.push("changes_left");
    if (c.head) set["swept_head"] = c.head;
  }
  await record(ctx, cfg.url, index, set, unset);
  return { ...out, read: true, ...(cfg.skipped ? { skipped: cfg.skipped } : {}) };
}

// ── write-ups ─────────────────────────────────────────────────────────────

/** How much of a feature's history a write-up's prompt hands over: all of it, or its first and its last changes (stakgraph's summarizer). */
export const FIRST_CHANGES = 8;
export const LAST_CHANGES = 100;

/** One change of a feature's history, as a write-up's prompt reads it. */
export interface Past {
  kind: string;
  number?: number;
  sha?: string;
  title: string;
  at: string;
  summary: string;
  files: string[];
  declarations: string[];
}

const pastOf = (n: Found): Past => {
  const p = n.properties;
  const number = typeof p["number"] === "number" ? p["number"] : Number(p["number"]);
  return {
    kind: text(p["kind"]) ?? "pull_request",
    ...(Number.isFinite(number) ? { number } : {}),
    ...(text(p["sha"]) ? { sha: text(p["sha"]) } : {}),
    title: text(p["title"]) ?? "",
    at: text(p["at"]) ?? "",
    summary: text(p["summary"]) ?? "",
    files: strings(p["files"]),
    declarations: strings(p["declarations"]),
  };
};

const oldestFirst = (a: Past, b: Past) => Date.parse(a.at) - Date.parse(b.at) || (a.number ?? 0) - (b.number ?? 0) || (a.sha ?? "").localeCompare(b.sha ?? "");

/** One change, for a write-up's prompt (stakgraph's `formatPRForSummary` and `formatCommitForSummary`). */
export function pastText(c: Past): string {
  const head = c.kind === "commit" ? `### Commit ${(c.sha ?? "").slice(0, 7)}: ${c.title}\n**Committed**: ${c.at.slice(0, 10)}` : `### Pull request #${c.number ?? "?"}: ${c.title}\n**Merged**: ${c.at.slice(0, 10)}`;
  const files = c.files.length > 30 ? `${c.files.slice(0, 20).join(", ")} ... (${c.files.length - 20} more)` : c.files.join(", ");
  return [head, `**Summary**: ${c.summary}`, ...(files ? [`**Files changed**: ${files}`] : []), ...(c.declarations.length ? [`**New declarations**: ${c.declarations.join("; ")}`] : [])].join("\n");
}

/** What the model is told when the Concept that says how is not there to read. */
const DOCS_FALLBACK =
  "Write a short, high-level write-up of this software feature for the developers who work on it, in markdown, at most 6,000 characters: an overview, its core files and what each is for, its main parts, endpoints and data models. No code. Answer `docs`, or `unchanged: true` when its write-up still holds.";

/** The whole prompt of one feature's write-up (stakgraph's `buildSummaryPrompt`): the history, oldest first, cut to its first and last changes when it is long. */
export function summaryPromptFor(o: { instructions: string; repository: string; name: string; description: string; docs: string; history: Past[] }): string {
  const all = [...o.history].sort(oldestFirst);
  const cut = all.length > FIRST_CHANGES + LAST_CHANGES;
  const shown = cut ? [...all.slice(0, FIRST_CHANGES), ...all.slice(-LAST_CHANGES)] : all;
  const pulls = all.filter((c) => c.kind !== "commit").length;
  const gap = `\n\n---\n**[A gap in the history: what follows are its ${LAST_CHANGES} most recent changes]**\n---`;
  return [
    o.instructions.trim() || DOCS_FALLBACK,
    "",
    `Repository: ${o.repository}`,
    `Feature: ${o.name}`,
    `Description: ${o.description}`,
    `Changes in its history: ${all.length} (${pulls} ${pulls === 1 ? "pull request" : "pull requests"}, ${all.length - pulls} ${all.length - pulls === 1 ? "commit" : "commits"})`,
    ...(o.docs.trim() ? ["", "## Its write-up now", "", o.docs.trim(), "", "---"] : []),
    "",
    cut ? `## The first ${FIRST_CHANGES} and the last ${LAST_CHANGES} changes of its history, oldest first` : "## Its whole history, oldest first",
    "",
    shown.map((c, i) => pastText(c) + (cut && i === FIRST_CHANGES - 1 ? gap : "")).join("\n\n"),
    "",
    "---",
    "",
    o.docs.trim()
      ? "Update this feature's write-up from its history, or answer `unchanged: true` when it still holds."
      : "Write this feature's write-up from its history.",
  ].join("\n");
}

export interface SummaryPrepared {
  /** One prompt for each feature to write up. */
  prompts: string[];
  /** Which feature each prompt is about, beside it. */
  asked: Array<{ name: string }>;
  /** Every feature a change touched this run: their links are weighed again. */
  features: string[];
  /** Features someone edited: not asked about, and left as they are. */
  edited: string[];
}

/**
 * The write-ups' first step, at the end of a sweep: a prompt for each feature
 * a change touched this run (`apply`'s answers, `touched`, `created` and
 * `updated`), from its name, description, write-up and history. A feature
 * someone edited is not asked about.
 */
export async function summaryPrompts(ctx: Ctx, cfg: { url: string; applied?: unknown[]; instructions?: string }): Promise<SummaryPrepared> {
  const names = new Set<string>();
  for (const a of cfg.applied ?? []) {
    const x = a as Partial<Applied> | undefined;
    if (x?.read) for (const name of [...(x.touched ?? []), ...(x.created ?? []), ...(x.updated ?? [])]) names.add(name);
  }
  if (!names.size) return { prompts: [], asked: [], features: [], edited: [] };
  const features = (await featuresOf(ctx, (await indexes(ctx)).get(cfg.url))).filter((f) => names.has(f.name));
  const ours = features.filter((f) => f.ours);
  const history = await changesOf(ctx, cfg.url, ours.map((f) => f.ref_id));
  const repository = conceptName(cfg.url);
  return {
    prompts: ours.map((f) =>
      summaryPromptFor({ instructions: cfg.instructions ?? "", repository, name: bareName(f.name, repository), description: f.description, docs: f.docs, history: (history.get(f.ref_id) ?? []).map(pastOf) }),
    ),
    asked: ours.map((f) => ({ name: f.name })),
    features: features.map((f) => f.name),
    edited: features.filter((f) => !f.ours).map((f) => f.name),
  };
}

export interface Summarized {
  written: string[];
  /** The model said the write-up still holds. */
  unchanged: string[];
  /** Features someone edited: left as they are. */
  edited: string[];
  failed: Array<{ name: string; why: string }>;
  cost: number;
}

/**
 * Write each answer, `{ docs }` or `{ unchanged: true }`, onto its feature,
 * in place, and keep the hash of its text in `feature_text`. A feature whose
 * text is no longer as the sweep wrote it was edited by someone and is left
 * alone. Each call's cost is added to `features_spent` as its answer is read.
 */
export async function summaries(ctx: Ctx, cfg: { url: string; asked?: Array<{ name: string }>; answers?: unknown[]; edited?: string[] }): Promise<Summarized> {
  const out: Summarized = { written: [], unchanged: [], edited: [...(cfg.edited ?? [])], failed: [], cost: 0 };
  const asked = cfg.asked ?? [];
  if (!asked.length) return out;
  let index = (await indexes(ctx)).get(cfg.url);
  const stamp = stamps(index?.featureText);
  const pages = await concepts(ctx, asked.map((a) => a.name));
  for (const [i, a] of asked.entries()) {
    const answer = cfg.answers?.[i] as { docs?: unknown; unchanged?: unknown } | undefined;
    const cost = costOf(answer);
    out.cost += cost;
    const set: Record<string, number | string[]> = spent(index, cost);
    const page = pages.get(a.name);
    const docs = typeof answer?.docs === "string" ? answer.docs.trim() : "";
    if (!page || !stamp.has(a.name)) out.failed.push({ name: a.name, why: "it is no longer one of the repository's features" });
    else if (answer?.unchanged === true || (docs && docs === text(page.properties["docs"]))) out.unchanged.push(a.name);
    else if (!docs) out.failed.push({ name: a.name, why: "the call did not answer" });
    else if (textOf(page) !== stamp.get(a.name)) out.edited.push(a.name);
    else {
      await graph(ctx, "edit-node", { ref_id: page.ref_id, ...textChange(page, { docs }) });
      const now = (await concepts(ctx, [a.name])).get(a.name);
      if (now) stamp.set(a.name, textOf(now));
      set["feature_text"] = [...stamp].map(([name, hash]) => `${name}@${hash}`);
      out.written.push(a.name);
    }
    if (!Object.keys(set).length) continue;
    await record(ctx, cfg.url, index, set, []);
    index = (await indexes(ctx)).get(cfg.url);
  }
  out.cost = round(out.cost);
  return out;
}

// ── links ─────────────────────────────────────────────────────────────────

/** The write-up names the file: its path, its name, or the path from any folder down (stakgraph's `isFileInDocumentation`). */
export function namedIn(path: string, docs: string): boolean {
  if (!docs) return false;
  const lower = docs.toLowerCase();
  const parts = path.split("/");
  return parts.some((_, i) => lower.includes(parts.slice(i).join("/").toLowerCase()));
}

/**
 * Each file's importance to a feature, from 0 to 1, as stakgraph's
 * `linkConceptsToFiles` weighs it: the share of the feature's changes that
 * touched the file, × 0.49, or 0.5 + share × 0.5 when its write-up names the
 * file. The files its first list named are 1.
 */
export function importances(o: { docs: string; history: string[][]; listed?: Iterable<string> }): Map<string, number> {
  const counts = new Map<string, number>();
  for (const files of o.history) for (const path of new Set(files)) counts.set(path, (counts.get(path) ?? 0) + 1);
  const out = new Map<string, number>();
  for (const [path, n] of counts) {
    const share = n / o.history.length;
    out.set(path, round(namedIn(path, o.docs) ? 0.5 + share * 0.5 : share * 0.49));
  }
  for (const path of o.listed ?? []) out.set(path, 1);
  return out;
}

export interface Linked {
  /** The repository's features, all of them linked. */
  features: number;
  /** Links written from a feature to a file, weighed again, and taken out. */
  linked: number;
  weighed: number;
  unlinked: number;
  /** Links written from a change to a file it changed. */
  changes: number;
  /** Features put under the repository's Concept again. */
  placed: number;
  /** Paths a feature or a change names that the index does not hold: passed by. */
  missing: number;
}

const key = (e: { source: string; edge_type: string; target: string }) => `${e.source} ${e.edge_type} ${e.target}`;

/**
 * Put every link of a repository's features and changes to its files right,
 * by repository and path: each feature's `MODIFIES { importance }` to each
 * `CodeFile` its changes touched or its first list named, and each change's
 * `MODIFIES` to each file it changed, so links lost to an index rebuilt from
 * nothing are written again. A link that is missing is written; one no longer
 * wanted is taken out; the importance of a feature in `touched` (its history
 * or write-up changed) is weighed again. Each feature is under the
 * repository's Concept. A path the index does not hold is passed by.
 */
export async function links(ctx: Ctx, cfg: { url: string; touched?: string[] }): Promise<Linked> {
  const out: Linked = { features: 0, linked: 0, weighed: 0, unlinked: 0, changes: 0, placed: 0, missing: 0 };
  const index = (await indexes(ctx)).get(cfg.url);
  const features = await featuresOf(ctx, index);
  const changes = await all(ctx, CHANGE, { repo: cfg.url });
  out.features = features.length;
  if (!features.length && !changes.length) return out;
  const files = new Map((await all(ctx, FILE, { repo: cfg.url })).flatMap((n) => (text(n.properties["path"]) ? [[text(n.properties["path"])!, n.ref_id] as const] : [])));
  const fileRefs = new Set(files.values());
  const repository = conceptName(cfg.url);
  const parent = (await concepts(ctx, [repository])).get(repository);
  const edges = await edgesAmong(ctx, [...features.map((f) => f.ref_id), ...changes.map((c) => c.ref_id), ...(parent ? [parent.ref_id] : [])], [...fileRefs]);
  const has = new Set(edges.map(key));
  const byChange = new Map(changes.map((c) => [c.ref_id, c]));
  const history = new Map<string, Found[]>();
  const linkedFiles = new Map<string, string[]>();
  for (const e of edges) {
    if (e.edge_type === TOUCHES && byChange.has(e.source)) (history.get(e.target) ?? history.set(e.target, []).get(e.target)!).push(byChange.get(e.source)!);
    if (e.edge_type === MODIFIES && fileRefs.has(e.target)) (linkedFiles.get(e.source) ?? linkedFiles.set(e.source, []).get(e.source)!).push(e.target);
  }
  const listed = firstLists(index?.featureFiles, features.map((f) => f.name));
  const touched = new Set(cfg.touched ?? []);
  const missing = new Set<string>();
  const write: Triplet[] = [];
  const weigh: Array<{ source_ref_id: string; target_ref_id: string; importance: number }> = [];
  const unlink: Array<{ source_ref_id: string; target_ref_id: string }> = [];
  for (const f of features) {
    const wanted = new Map<string, number>();
    for (const [path, importance] of importances({ docs: f.docs, history: (history.get(f.ref_id) ?? []).map((c) => strings(c.properties["files"])), listed: listed.get(f.name) })) {
      if (files.has(path)) wanted.set(files.get(path)!, importance);
      else missing.add(path);
    }
    for (const [file, importance] of wanted) {
      // A Concept is strut's type, so no package may carry a rule from it: the first link writes it.
      if (!has.has(key({ source: f.ref_id, edge_type: MODIFIES, target: file }))) write.push({ source_ref_id: f.ref_id, target_ref_id: file, edge_type: MODIFIES, edge_data: { importance }, create_schema_if_missing: true });
      else if (touched.has(f.name)) weigh.push({ source_ref_id: f.ref_id, target_ref_id: file, importance });
    }
    for (const file of linkedFiles.get(f.ref_id) ?? []) if (!wanted.has(file)) unlink.push({ source_ref_id: f.ref_id, target_ref_id: file });
    if (parent && !has.has(key({ source: parent.ref_id, edge_type: PARENT_OF, target: f.ref_id }))) {
      write.push({ source_ref_id: parent.ref_id, target_ref_id: f.ref_id, edge_type: PARENT_OF });
      out.placed++;
    }
  }
  out.linked = write.length - out.placed;
  for (const c of changes) {
    for (const path of new Set(strings(c.properties["files"]))) {
      const file = files.get(path);
      if (!file) missing.add(path);
      else if (!has.has(key({ source: c.ref_id, edge_type: MODIFIES, target: file }))) {
        write.push({ source_ref_id: c.ref_id, target_ref_id: file, edge_type: MODIFIES });
        out.changes++;
      }
    }
  }
  await link(ctx, write);
  for (const w of weigh) await graph(ctx, "edit-edge", { source_ref_id: w.source_ref_id, edge_type: MODIFIES, target_ref_id: w.target_ref_id, edge_data: { importance: w.importance } });
  for (const u of unlink) await graph(ctx, "delete-edge", { ...u, edge_type: MODIFIES });
  out.weighed = weigh.length;
  out.unlinked = unlink.length;
  out.missing = missing.size;
  return out;
}

// ── a repository that leaves ──────────────────────────────────────────────

/**
 * The features and changes of a repository that left the box go with it,
 * except a feature someone edited: theirs stays. Read before its `CodeIndex`
 * is deleted, which holds the list. Nothing for one still on the box (its
 * index turned off): its features, changes and what the sweep keeps stay.
 */
export async function forgetFeatures(ctx: Ctx, url: string): Promise<{ features: string[]; kept: string[]; changes: number }> {
  const out = { features: [] as string[], kept: [] as string[], changes: 0 };
  if ((await repositories(ctx)).some((r) => r.url === url)) return out;
  const reason = "its repository left the box";
  for (const f of await featuresOf(ctx, (await indexes(ctx)).get(url))) {
    if (!f.ours) {
      out.kept.push(f.name);
      continue;
    }
    await graph(ctx, "delete-node", { ref_id: f.ref_id, reason });
    out.features.push(f.name);
  }
  for (const c of await all(ctx, CHANGE, { repo: url })) {
    await graph(ctx, "delete-node", { ref_id: c.ref_id, reason });
    out.changes++;
  }
  return out;
}
