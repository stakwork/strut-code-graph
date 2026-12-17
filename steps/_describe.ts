/**
 * The describe pass: a sentence for each piece of code the index holds, so
 * it is found by what it does and not only by its name.
 *
 * A node is described once for each version of its text: `described` is the
 * `hash` its description was written for, and a node whose two differ is
 * stale. Stale nodes are taken a file at a time, one model call for a file:
 * the model is handed the file's text at the indexed commit and asked for a
 * description of the file and of each stale thing in it. A file too long
 * for one call is handed over in pieces cut at line ends, each with the
 * things that start in it; nothing is cut off.
 *
 * The call itself is the workflow's, not a step's of this package: strut's
 * own `llm` step, once for each prompt, where a run shows it and its cost.
 * (A package's step may not read the box's model keys, so it could not make
 * the call if it tried.) This package's two steps stand either side of it:
 * `prompts` says what to ask, and `descriptions` writes the answers.
 *
 * What the model is told about a good description is a Concept page,
 * `Code Descriptions`, which the workflow reads and hands in. This file
 * holds only what no page may change: what is asked for, and how an answer
 * is read.
 */
import { AT_ONCE, CLASS, DATA_MODEL, ENDPOINT, FILE, FUNCTION, PAGE, graph, held, indexes, pool, record as recordIndex, strut, text, type Ctx, type Have, type Index } from "./_graph.js";

/** The types that get a description, and what the model is told each is. A
 *  request and a test get none: what they are called says what they are. */
export const DESCRIBED: Record<string, string> = {
  [FILE]: "file",
  [FUNCTION]: "function",
  [CLASS]: "class",
  [DATA_MODEL]: "data type",
  [ENDPOINT]: "endpoint",
  [PAGE]: "page",
};

/** The most files one run describes. A run that leaves some says how many. */
export const MAX_FILES = 100;

/** The most text one run hands to the model, in characters: its prompts are
 *  one step's output, which strut holds whole and caps at 8 MB. */
const MAX_RUN_CHARS = 1_500_000;

/** The most of a file handed to the model in one call, in characters. */
export const MAX_CHARS = 60_000;

/** The longest description kept, in characters: a file's, then any other's. */
const FILE_MOST = 1200;
const MOST = 400;

/**
 * What describing one file costs at the workflow's default model, in
 * dollars: a call for each file, its prompt the page and the file. Measured
 * on 2026-12-08 (`sonnet`, first passes on peel): stakwork/strut 1,841 files
 * $39.57 ($0.021 a file), stakwork/stadeum 265 files $4.06 ($0.015), and
 * this package's 8 files $0.149 ($0.019). The same passes by size ran from
 * $0.31 to $1.74 a megabyte, so the count of files is what tells. A person
 * turning descriptions on sees the first pass's cost from it; later passes
 * describe only what changed.
 */
export const COST_PER_FILE = 0.02;

/** What the first pass over `files` indexed files costs, in dollars, to the
 *  cent (half a cent up, as floating point can land just under it). */
export const estimate = (files: number) => Math.round(files * COST_PER_FILE * 100 + 1e-9) / 100;

/**
 * The repository a scheduled `describe` takes next: one whose descriptions
 * a person turned on, indexed, and not described at the commit its index
 * is of. One a run, the first by address, so a run's cap holds for one
 * repository at a time. Not one a run is describing at that commit: a run
 * that is going, or one that died before it said how it ended, which is
 * not tried again until a new commit is indexed, so a run that keeps
 * dying does not keep spending.
 */
export const next = (index: Iterable<Index>): string | undefined =>
  [...index]
    .filter((i) => i.describe && i.indexing && i.commit && i.described !== i.commit && i.describing !== i.commit)
    .map((i) => i.repo)
    .sort()[0];

/** What the model is told when the page is not there to read. */
const FALLBACK = "Describe each item in one plain sentence: what it does and what it is for. Say only what the code shows.";

/** A piece of a file: lines `first` to `last`, each starting with its number. */
export interface Window {
  first: number;
  last: number;
  text: string;
}

/**
 * A file's text as pieces of at most `max` characters, cut at line ends,
 * every line numbered. None for a file with a line longer than a piece:
 * that is minified or generated, not code a person wrote.
 */
export function windows(source: string, max: number): Window[] | undefined {
  const lines = source.split("\n");
  if (lines.at(-1) === "") lines.pop();
  const out: Window[] = [];
  let first = 1;
  let held: string[] = [];
  let size = 0;
  for (const [i, line] of lines.entries()) {
    const numbered = `${i + 1}\t${line}`;
    if (numbered.length > max) return undefined;
    if (held.length && size + numbered.length + 1 > max) {
      out.push({ first, last: i, text: held.join("\n") });
      first = i + 1;
      held = [];
      size = 0;
    }
    held.push(numbered);
    size += numbered.length + 1;
  }
  if (held.length) out.push({ first, last: lines.length, text: held.join("\n") });
  return out;
}

/** One thing the model is asked to describe, by its number. */
export interface Ask {
  n: number;
  node: Have;
  what: string;
}

const lineOf = (h: Have, field: "start" | "end") => Number(h.props[field] ?? 0);

/** How a node is named to the model. */
function whatIs(h: Have): string {
  const name = text(h.props["name"]) ?? "";
  if (h.type === FILE) return "the file as a whole";
  const word = h.type === CLASS && h.props["kind"] === "trait" ? "interface" : (DESCRIBED[h.type] ?? "item");
  const verb = text(h.props["verb"]);
  return `${word} \`${verb ? `${verb} ` : ""}${name}\` (lines ${lineOf(h, "start")} to ${lineOf(h, "end")})`;
}

/**
 * What is asked with one piece of a file: the stale things that start in
 * it, numbered from 1 in the order they come, and, with the first piece,
 * the file itself as 0.
 */
export function asks(stale: Have[], window: Window, first: boolean): Ask[] {
  const out: Ask[] = [];
  const file = stale.find((h) => h.type === FILE);
  if (first && file) out.push({ n: 0, node: file, what: whatIs(file) });
  const inside = stale
    .filter((h) => h.type !== FILE && lineOf(h, "start") >= window.first && lineOf(h, "start") <= window.last)
    .sort((a, b) => lineOf(a, "start") - lineOf(b, "start") || a.type.localeCompare(b.type) || String(a.props["name"]).localeCompare(String(b.props["name"])));
  for (const node of inside) out.push({ n: out.filter((a) => a.n > 0).length + 1, node, what: whatIs(node) });
  return out;
}

/** The whole prompt of one call: the page's instructions, the piece of the file, and what is asked. */
export function promptFor(o: { instructions: string; url: string; path: string; lines: number; window: Window; pieces: number; asks: Ask[] }): string {
  const part = o.pieces > 1 ? `, lines ${o.window.first} to ${o.window.last} of ${o.lines}` : "";
  return [
    o.instructions.trim() || FALLBACK,
    "",
    `Repository: ${o.url}`,
    `File: ${o.path}${part}. Each line starts with its number.`,
    "",
    "<file>",
    o.window.text,
    "</file>",
    "",
    "Describe each of these, by its number:",
    ...o.asks.map((a) => `${a.n}. ${a.what}`),
    "",
    "Answer with one description for each number, and for no other.",
  ].join("\n");
}

const tidy = (said: unknown, most: number): string => {
  const s = typeof said === "string" ? said.replace(/\s+/g, " ").trim() : "";
  return s.length > most ? `${s.slice(0, most - 1).trimEnd()}…` : s;
};

/** A file of the checkout as text. None when it is not there, or is not text. */
export async function read(ctx: Ctx, checkout: string, path: string): Promise<string | undefined> {
  const artifacts = ctx.services?.artifacts;
  if (!artifacts?.read || !ctx.runId) throw new Error("this strut server keeps no files for a run, so a checkout cannot be read");
  const dir = await artifacts.dir(ctx.runId);
  if (!checkout.startsWith(`${dir}/`)) throw new Error("the checkout is not in the run's own directory");
  let bytes: Uint8Array;
  try {
    bytes = await artifacts.read(ctx.runId, `${checkout.slice(dir.length + 1)}/${path}`);
  } catch {
    return undefined;
  }
  const source = Buffer.from(bytes).toString("utf8");
  return source.includes("\u0000") ? undefined : source;
}

/** Record that nodes are described at their text as it is, with or without a description. */
const record = (ctx: Ctx, nodes: Array<{ ref: string; hash: string; description?: string }>) =>
  pool(nodes, AT_ONCE, (n) => graph(ctx, "edit-node", { ref_id: n.ref, node_data: { ...(n.description ? { description: n.description } : {}), described: n.hash } }));

/** One thing a call asks about: its number in the call, its node, and the text it is described at. */
export interface Asked {
  n: number;
  ref: string;
  hash: string;
  /** It is the file: its description may be longer. */
  file?: true;
}

export interface Prepared {
  /** The repository: the one asked for, or the one a scheduled run took. None when none waits. */
  url?: string;
  commit?: string;
  /** One prompt for each call, and beside it what that call asks about. */
  prompts: string[];
  asked: Asked[][];
  /** Files taken this run, and files still waiting for a later one. */
  files: number;
  left: number;
  why?: string;
  /** Files taken but not handed to the model: gone, not text, or not written by a person. */
  skipped?: string[];
}

/**
 * What to ask the model about one repository: for up to `max_files` files
 * with something stale in them, the prompt of each call. The text is read
 * at the commit the index is of, so a description is of the text its `hash`
 * is of. A file that cannot be handed over is recorded as described at this
 * text, with no description, and is asked about again only when it changes.
 */
export async function prompts(ctx: Ctx, cfg: { url?: string; instructions?: string; max_files?: number; max_chars?: number }): Promise<Prepared> {
  const all = await indexes(ctx);
  const url = cfg.url || next(all.values());
  if (!url) return { prompts: [], asked: [], files: 0, left: 0, why: "no repository waits for descriptions" };
  const index = all.get(url);
  if (!index?.commit) return { url, prompts: [], asked: [], files: 0, left: 0, why: "its code is not indexed yet" };

  const stale = new Map<string, Have[]>();
  for (const h of (await held(ctx, url)).values()) {
    const hash = text(h.props["hash"]);
    const path = text(h.props["path"]);
    if (!(h.type in DESCRIBED) || !hash || !path || text(h.props["described"]) === hash) continue;
    (stale.get(path) ?? stale.set(path, []).get(path)!).push(h);
  }
  const paths = [...stale.keys()].sort();
  const out: Prepared = { url, commit: index.commit, prompts: [], asked: [], files: 0, left: paths.length };
  if (!paths.length) return out;

  const checkout = await strut<{ path: string }>(ctx, "git/checkout", { repo: url, ref: index.commit });
  const skipped: string[] = [];
  let size = 0;
  for (const path of paths.slice(0, cfg.max_files ?? MAX_FILES)) {
    const nodes = stale.get(path)!;
    const source = await read(ctx, checkout.path, path);
    const pieces = source === undefined ? undefined : windows(source, cfg.max_chars ?? MAX_CHARS);
    const calls: Array<{ prompt: string; asked: Ask[] }> = [];
    for (const [i, window] of (pieces ?? []).entries()) {
      const asked = asks(nodes, window, i === 0);
      if (asked.length) calls.push({ prompt: promptFor({ instructions: cfg.instructions ?? "", url, path, lines: pieces!.at(-1)!.last, window, pieces: pieces!.length, asks: asked }), asked });
    }
    // This file would take the run past what it may hand over: it waits, unless it is the first.
    const chars = calls.reduce((sum, c) => sum + c.prompt.length, 0);
    if (out.files && size + chars > MAX_RUN_CHARS) break;
    size += chars;
    out.files++;
    if (!pieces) skipped.push(path);
    // What no call asks about is recorded now: nothing more will be said of it at this text.
    const inCalls = new Set(calls.flatMap((c) => c.asked.map((a) => a.node.ref_id)));
    await record(ctx, nodes.filter((h) => !inCalls.has(h.ref_id)).map((h) => ({ ref: h.ref_id, hash: String(h.props["hash"]) })));
    for (const call of calls) {
      out.prompts.push(call.prompt);
      out.asked.push(call.asked.map((a) => ({ n: a.n, ref: a.node.ref_id, hash: String(a.node.props["hash"]), ...(a.node.type === FILE ? { file: true as const } : {}) })));
    }
  }
  out.left = paths.length - out.files;
  if (skipped.length) out.skipped = skipped;
  // Before anything is spent: a run that dies from here on is not taken again at this commit.
  if (out.prompts.length) await recordIndex(ctx, url, index, { describing: index.commit }, []);
  return out;
}

export interface Written {
  /** Model calls answered, and calls that failed: what those asked about waits for a later run. */
  calls: number;
  failed: number;
  /** Descriptions written. */
  described: number;
  /** What the calls cost, in dollars. */
  cost: number;
}

/**
 * Write the model's answers: `asked[i]` is what call `i` asked about, and
 * `answers[i]` what it answered, `{ descriptions: [{ n, description }] }`.
 * A call that did not answer in that shape failed: what it asked about
 * stays stale. Within a call that answered, a thing it said nothing of is
 * recorded as described with no description.
 */
export async function descriptions(ctx: Ctx, cfg: { asked: Asked[][]; answers: unknown[]; url?: string; commit?: string; left?: number }): Promise<Written> {
  const out = await write(ctx, cfg);
  if (cfg.url && cfg.commit) await progress(ctx, cfg.url, cfg.commit, { ...out, left: cfg.left ?? 0 });
  return out;
}

/**
 * Say on the repository's `CodeIndex` how a run ended: what it cost, that
 * no run is describing it now, and, once no file is left, that its
 * descriptions are of this commit, so a scheduled run passes it by until a
 * new commit is indexed. What a call failed to describe waits for that
 * commit too: a run is never taken again at a commit to try what failed,
 * so a model that keeps failing does not keep spending.
 */
async function progress(ctx: Ctx, url: string, commit: string, run: Written & { left: number }): Promise<void> {
  const index = (await indexes(ctx)).get(url);
  if (!index) return;
  const set: Record<string, string | number> = {};
  if (run.cost > 0) set["spent"] = Math.round(((index.spent ?? 0) + run.cost) * 10000) / 10000;
  if (run.left === 0 && index.described !== commit) set["described"] = commit;
  const unset = index.describing ? ["describing"] : [];
  if (Object.keys(set).length || unset.length) await recordIndex(ctx, url, index, set, unset);
}

async function write(ctx: Ctx, cfg: { asked: Asked[][]; answers: unknown[] }): Promise<Written> {
  const out: Written = { calls: 0, failed: 0, described: 0, cost: 0 };
  const writes: Array<{ ref: string; hash: string; description?: string }> = [];
  for (const [i, asked] of cfg.asked.entries()) {
    const answer = cfg.answers[i] as { descriptions?: unknown; cost?: unknown } | undefined;
    if (!answer || typeof answer !== "object" || !Array.isArray(answer.descriptions)) {
      out.failed++;
      continue;
    }
    out.calls++;
    if (typeof answer.cost === "number" && Number.isFinite(answer.cost)) out.cost += answer.cost;
    const said = new Map<number, string>();
    for (const d of answer.descriptions as Array<{ n?: unknown; description?: unknown }>) if (typeof d?.n === "number") said.set(d.n, typeof d.description === "string" ? d.description : "");
    for (const a of asked) {
      const description = tidy(said.get(a.n), a.file ? FILE_MOST : MOST);
      if (description) out.described++;
      writes.push({ ref: a.ref, hash: a.hash, ...(description ? { description } : {}) });
    }
  }
  await record(ctx, writes);
  out.cost = Math.round(out.cost * 10000) / 10000;
  return out;
}
