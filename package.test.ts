/**
 * stadeum/code-graph on a strut server, the way it runs on a box: installed
 * from this directory (`file:`) into a strut started in this process from a
 * checkout of stakwork/strut (`STRUT_DIR`, default `../strut`, with its
 * install), on a LadybugDB file. A small repository on this machine stands
 * in for one of the box's: its `Repository` node is written here as
 * stadeum/code would write it (the package reads that type and requires no
 * package), and its head is moved by hand as Code's `check` moves it.
 *
 * The passes need stakgraph's CLI with its `graph` command
 * (stakwork/stakgraph#1876) on PATH, or at `STAKGRAPH_BIN`. Without one
 * those tests skip themselves; what a pass is planned from is tested
 * either way.
 *
 *   STRUT_DIR=../strut STAKGRAPH_BIN=/path/to/stakgraph npm test
 */
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { randomBytes } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { KINDS, LINKS, TYPES, codeId, filesIn, globRe, parsedSize, pending as pendingOf, plan, repeats, statusOf, wanted, wordsOf, type Ctx, type Have, type Index, type Parsed, type ParsedNode } from "./steps/_graph.ts";
import { DESCRIBED, asks, estimate, next, promptFor, windows } from "./steps/_describe.ts";
import { conceptName, textOf } from "./steps/_document.ts";
import { SKIP, advance, bareName, changePromptFor, decisionOf, featureName, firstLists, idsOf, importances, isRead, listPromptFor, namedIn, sizeOf, stamps, summaryPromptFor, upkeep, withThemes, type Past } from "./steps/_features.ts";
import { changeText, changesSince, commitText, github as githubApi, githubRepo, isGitHubApi, pullRequestText, type GitHub } from "./steps/_github.ts";

const STRUT = resolve(process.env["STRUT_DIR"] ?? "../strut");
const HERE = resolve(".");
const from = async <T>(path: string): Promise<T> => (await import(pathToFileURL(join(STRUT, "src", path)).href)) as T;

// The parser, when this machine has one: put first on the PATH strut hands a step's programs.
if (process.env["STAKGRAPH_BIN"]) process.env["PATH"] = `${dirname(resolve(process.env["STAKGRAPH_BIN"]))}${delimiter}${process.env["PATH"] ?? ""}`;
const HAS_PARSER = (() => {
  try {
    // An older stakgraph reads `graph` as a path and prints its own help.
    return execFileSync("stakgraph", ["graph", "--help"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).includes("stakgraph graph");
  } catch {
    return false;
  }
})();

const URL_ = "https://example.test/acme/app";

const node = (node_type: string, file: string, name: string, more: Partial<ParsedNode> = {}): ParsedNode => ({
  key: node_type === "File" ? `File:${file}` : `${node_type}:${file}:${more.operand ? `${more.operand}.` : ""}${name}`,
  node_type,
  name,
  file,
  start: 1,
  end: 2,
  hash: "h1",
  ...more,
});

const PARSED: Parsed = {
  nodes: [
    node("File", "src/a.ts", "a.ts"),
    node("Function", "src/a.ts", "run"),
    node("Function", "src/a.ts", "add", { operand: "Calc", start: 5, end: 9 }),
    node("Class", "src/a.ts", "Calc"),
    node("Trait", "src/a.ts", "Shape"),
    node("Endpoint", "src/a.ts", "/users", { verb: "GET" }),
    node("UnitTest", "src/a.test.ts", "adds"),
    node("Var", "src/a.ts", "LIMIT"),
    node("Import", "src/a.ts", ""),
    node("Directory", "src", "src"),
  ],
  edges: [
    { source: "File:src/a.ts", edge_type: "CONTAINS", target: "Function:src/a.ts:run" },
    { source: "File:src/a.ts", edge_type: "CONTAINS", target: "Var:src/a.ts:LIMIT" },
    { source: "Function:src/a.ts:run", edge_type: "CALLS", target: "Function:src/a.ts:Calc.add" },
    { source: "Function:src/a.ts:run", edge_type: "CALLS", target: "Function:src/a.ts:run" },
    { source: "Function:src/a.ts:run", edge_type: "CONTAINS", target: "Var:src/a.ts:LIMIT" },
    { source: "Class:src/a.ts:Calc", edge_type: "OPERAND", target: "Function:src/a.ts:Calc.add" },
    { source: "Class:src/a.ts:Calc", edge_type: "IMPLEMENTS", target: "Trait:src/a.ts:Shape" },
    { source: "Endpoint:src/a.ts:/users", edge_type: "HANDLER", target: "Function:src/a.ts:run" },
    { source: "UnitTest:src/a.test.ts:adds", edge_type: "CALLS", target: "Function:src/a.ts:Calc.add" },
  ],
};

const k = (parsedKey: string) => codeId(URL_, parsedKey);

describe("what a pass is planned from", () => {
  it("keeps the parser's files, functions, classes, data types, endpoints, requests, pages and tests, and nothing else", () => {
    const want = wanted(URL_, PARSED);
    assert.deepEqual(
      [...want.values()].map((w) => `${w.type} ${w.data["name"]}`).sort(),
      ["CodeClass Calc", "CodeClass Shape", "CodeEndpoint /users", "CodeFile a.ts", "CodeFunction Calc.add", "CodeFunction run", "CodeTest adds"],
    );
    const add = want.get(k("Function:src/a.ts:Calc.add"))!;
    assert.deepEqual(add.data, { code_id: k("Function:src/a.ts:Calc.add"), repo: URL_, path: "src/a.ts", name: "Calc.add", words: "calc add", start: 5, end: 9, hash: "h1" });
    // A file has no lines; a class and a test say their kind; an endpoint its verb.
    assert.deepEqual(want.get(k("File:src/a.ts"))!.data, { code_id: k("File:src/a.ts"), repo: URL_, path: "src/a.ts", name: "a.ts", words: "a ts", hash: "h1" });
    assert.equal(want.get(k("Class:src/a.ts:Calc"))!.data["kind"], "class");
    assert.equal(want.get(k("Trait:src/a.ts:Shape"))!.data["kind"], "trait");
    assert.equal(want.get(k("UnitTest:src/a.test.ts:adds"))!.data["kind"], "unit");
    assert.equal(want.get(k("Endpoint:src/a.ts:/users"))!.data["verb"], "GET");
  });

  it("keeps a link when both ends are kept and the pair is one this package declares", () => {
    const want = wanted(URL_, PARSED);
    assert.deepEqual(want.get(k("File:src/a.ts"))!.out, [`CONTAINS ${k("Function:src/a.ts:run")}`]);
    // Not to itself, and not to a variable.
    assert.deepEqual(want.get(k("Function:src/a.ts:run"))!.out, [`CALLS ${k("Function:src/a.ts:Calc.add")}`]);
    // OPERAND is not kept: a method's name carries its class.
    assert.deepEqual(want.get(k("Class:src/a.ts:Calc"))!.out, [`IMPLEMENTS ${k("Trait:src/a.ts:Shape")}`]);
    assert.deepEqual(want.get(k("Endpoint:src/a.ts:/users"))!.out, [`HANDLER ${k("Function:src/a.ts:run")}`]);
    assert.equal(want.get(k("Function:src/a.ts:Calc.add"))!.links, undefined, "no links out, no hash of them");
  });

  it("keeps an interface once: the parser reads it as a trait and again as a data type", () => {
    const parsed: Parsed = {
      nodes: [
        node("File", "src/s.ts", "s.ts"),
        node("Trait", "src/s.ts", "Shape", { start: 1, end: 3 }),
        node("Datamodel", "src/s.ts", "Shape", { start: 1, end: 3 }),
        node("Class", "src/s.ts", "Square", { start: 5, end: 9 }),
        node("Datamodel", "src/s.ts", "Point", { start: 11, end: 11 }),
        node("File", "src/use.ts", "use.ts"),
      ],
      edges: [
        { source: "File:src/s.ts", edge_type: "CONTAINS", target: "Trait:src/s.ts:Shape" },
        { source: "File:src/s.ts", edge_type: "CONTAINS", target: "Datamodel:src/s.ts:Shape" },
        { source: "File:src/s.ts", edge_type: "CONTAINS", target: "Datamodel:src/s.ts:Point" },
        { source: "Class:src/s.ts:Square", edge_type: "IMPLEMENTS", target: "Trait:src/s.ts:Shape" },
        { source: "File:src/use.ts", edge_type: "IMPORTS", target: "Datamodel:src/s.ts:Shape" },
      ],
    };
    assert.deepEqual([...repeats(parsed.nodes)], [["Datamodel:src/s.ts:Shape", "Trait:src/s.ts:Shape"]]);
    const want = wanted(URL_, parsed);
    assert.deepEqual(
      [...want.values()].filter((w) => w.type !== "CodeFile").map((w) => `${w.type} ${w.data["name"]}`).sort(),
      ["CodeClass Shape", "CodeClass Square", "CodeDataModel Point"],
      "a data type that is only a data type stays",
    );
    const shape = k("Trait:src/s.ts:Shape");
    assert.deepEqual(want.get(k("File:src/s.ts"))!.out, [`CONTAINS ${shape}`, `CONTAINS ${k("Datamodel:src/s.ts:Point")}`].sort(), "contained once");
    assert.deepEqual(want.get(k("File:src/use.ts"))!.out, [`IMPORTS ${shape}`], "an import of the data type is an import of the interface");
    assert.deepEqual(want.get(k("Class:src/s.ts:Square"))!.out, [`IMPLEMENTS ${shape}`]);
  });

  it("hashes a node's links whatever order the parser gave them in", () => {
    const both = [
      { source: "File:src/a.ts", edge_type: "CONTAINS", target: "Function:src/a.ts:run" },
      { source: "File:src/a.ts", edge_type: "CONTAINS", target: "Class:src/a.ts:Calc" },
    ];
    const one = wanted(URL_, { nodes: PARSED.nodes, edges: both }).get(k("File:src/a.ts"))!;
    const other = wanted(URL_, { nodes: PARSED.nodes, edges: [...both].reverse() }).get(k("File:src/a.ts"))!;
    assert.ok(one.links);
    assert.equal(one.links, other.links);
    assert.notEqual(one.links, wanted(URL_, PARSED).get(k("File:src/a.ts"))!.links);
  });

  it("plans only the difference: a new node, a changed one, a moved one, a gone one, and the links not known to be in place", () => {
    const want = wanted(URL_, PARSED);
    const held = (key: string, props: Record<string, unknown>): Have => ({ ref_id: `ref-${key}`, type: want.get(key)?.type ?? "CodeFunction", key, props: { code_id: key, repo: URL_, ...props } });
    const asIs = (key: string): Have => held(key, { ...want.get(key)!.data, ...(want.get(key)!.links ? { links: want.get(key)!.links } : {}) });
    const have = new Map<string, Have>(
      [
        asIs(k("File:src/a.ts")),
        // Its text changed.
        held(k("Function:src/a.ts:run"), { ...want.get(k("Function:src/a.ts:run"))!.data, hash: "old", links: want.get(k("Function:src/a.ts:run"))!.links }),
        // It only moved, and LadybugDB hands a number back as it likes.
        held(k("Function:src/a.ts:Calc.add"), { ...want.get(k("Function:src/a.ts:Calc.add"))!.data, start: 1n, end: "9" }),
        // Its links were never recorded as written.
        held(k("Class:src/a.ts:Calc"), { ...want.get(k("Class:src/a.ts:Calc"))!.data }),
        asIs(k("Trait:src/a.ts:Shape")),
        // It was an endpoint with no verb, and had links it has no more.
        held(k("UnitTest:src/a.test.ts:adds"), { ...want.get(k("UnitTest:src/a.test.ts:adds"))!.data, skipped: "x", links: "stale" }),
        // Gone from the repository.
        held(k("Function:src/a.ts:gone"), { path: "src/a.ts", name: "gone", hash: "h" }),
      ].map((h) => [h.key, h]),
    );
    const p = plan(want, have);
    assert.deepEqual(p.create.map((w) => w.key), [k("Endpoint:src/a.ts:/users")]);
    assert.deepEqual(
      p.update.map((u) => [u.have.key, u.set, u.unset]),
      [
        [k("Function:src/a.ts:run"), { hash: "h1" }, []],
        [k("Function:src/a.ts:Calc.add"), { start: 5 }, []],
        [k("UnitTest:src/a.test.ts:adds"), {}, ["skipped"]],
      ],
    );
    assert.deepEqual(p.remove.map((h) => h.key), [k("Function:src/a.ts:gone")]);
    assert.deepEqual(p.relink.map((w) => w.key).sort(), [k("Class:src/a.ts:Calc"), k("Endpoint:src/a.ts:/users"), k("UnitTest:src/a.test.ts:adds")].sort());
    // And nothing at all when the graph holds what is wanted.
    const same = new Map([...want.values()].map((w) => [w.key, asIs(w.key)]));
    assert.deepEqual(plan(want, same), { create: [], update: [], remove: [], relink: [] });
  });

  it("declares in graph/ every type and every link the steps write", async () => {
    const files = (await readdir(join(HERE, "graph"))).filter((f) => f.endsWith(".yaml")).map((f) => f.slice(0, -5));
    assert.deepEqual(files.sort(), [...TYPES, "CodeIndex", "CodeChange"].sort());
    assert.deepEqual([...new Set(Object.values(KINDS).map((kind) => kind.type))].sort(), [...TYPES].sort());
    const declared: string[] = [];
    for (const type of TYPES) {
      const text = await readFile(join(HERE, "graph", `${type}.yaml`), "utf8");
      for (const m of text.matchAll(/^\s+- \[([A-Z_]+), ([A-Za-z]+)\]$/gm)) declared.push(`${type} ${m[1]} ${m[2]}`);
    }
    const written = LINKS.flatMap((l) => l.targets.map((t) => `${l.source} ${l.edge} ${t}`));
    assert.deepEqual(declared.sort(), written.sort());
    // A change's links: the features it belongs to, and the files it changed.
    const change = await readFile(join(HERE, "graph", "CodeChange.yaml"), "utf8");
    assert.deepEqual([...change.matchAll(/^\s+- \[([A-Z_]+), ([A-Za-z]+)\]$/gm)].map((m) => `${m[1]} ${m[2]}`), ["TOUCHES Concept", "MODIFIES CodeFile"]);
  });
});

describe("which repositories wait for a pass", () => {
  const A = "https://example.test/acme/a";
  const B = "https://example.test/acme/b";
  const C = "https://example.test/acme/c";
  const D = "https://example.test/acme/d";
  type Shell = NonNullable<NonNullable<Ctx["services"]>["shell"]>;
  const ok: Shell = async () => ({ code: 0, stdout: "Usage: stakgraph graph [OPTIONS] <FILE_OR_DIR>...", stderr: "", truncated: false, timedOut: false });
  /** A step context whose graph holds these nodes, by type. A type given as text is one the graph does not have. */
  const ctxOf = (nodes: Record<string, Array<Record<string, unknown>> | string>, shell: Shell = ok): Ctx => ({
    runId: "run",
    services: { shell, dataDir: "/" },
    registry: {
      "graph/find": {
        input: { parse: (v) => v },
        run: async (cfg) => {
          const held = nodes[(cfg as { node_type: string }).node_type] ?? [];
          return typeof held === "string" ? held : { nodes: held.map((properties, i) => ({ ref_id: `ref-${i}`, properties })) };
        },
      },
    },
  });
  const graph = {
    Repository: [
      { url: A, head: "a2" }, // indexed at an older commit
      { url: B, head: "b1" }, // indexed at its head
      { url: C, head: "c1" }, // turned on, never indexed
      { url: D }, // its head is not known yet
      { url: "https://example.test/acme/e", head: "e1" }, // a pass failed at this head
      { url: "https://example.test/acme/f", head: "f1" }, // never turned on
    ],
    CodeIndex: [
      { repo: A, commit: "a1", indexing: true },
      { repo: B, commit: "b1", indexing: true },
      { repo: C, indexing: true },
      { repo: D, indexing: true },
      { repo: "https://example.test/acme/e", commit: "e0", failed: "e1", problem: "too large to index", indexing: true },
    ],
  };

  it("names each repository turned on whose head its index is not at, but not one a pass already failed on there", async () => {
    assert.deepEqual(await pendingOf(ctxOf(graph)), { ingest: [A, C], forget: [] });
    assert.deepEqual(await pendingOf(ctxOf({ ...graph, Repository: [{ url: B, head: "b1" }] })), { ingest: [], forget: [] });
  });

  it("indexes none a person has not turned on, and hands each of those that still holds an index to `forget`", async () => {
    const off = {
      ...graph,
      CodeIndex: [
        { repo: A, commit: "a1" }, // turned off: its index goes
        { repo: B, commit: "b1", indexing: true },
        { repo: C, describe: true }, // never turned on, whatever else it says: nothing to take out
        { repo: "https://example.test/acme/e", failed: "e1", problem: "no access" }, // a failed pass may have left some
      ],
    };
    assert.deepEqual(await pendingOf(ctxOf(off)), { ingest: [], forget: [A, "https://example.test/acme/e"] });
    assert.deepEqual(await pendingOf(ctxOf({ ...graph, CodeIndex: [] })), { ingest: [], forget: [] }, "a box with nothing turned on has nothing to do");
  });

  it("names none on a server that keeps no repositories", async () => {
    assert.deepEqual(await pendingOf(ctxOf({ Repository: "graph/find: unknown type Repository", CodeIndex: [] })), { ingest: [], forget: [] });
  });

  it("names none, and says why, when this server has no stakgraph or one from before `graph`", async () => {
    const none = await pendingOf(
      ctxOf(graph, async () => {
        throw new Error("spawn stakgraph ENOENT");
      }),
    );
    assert.deepEqual(none.ingest, []);
    assert.deepEqual(none.forget, []);
    assert.equal(none.waiting, 2);
    assert.match(none.problem ?? "", /stakgraph is not on this server's PATH/);
    // An older one reads `graph` as a path and prints its own help, with exit code 0.
    const old = await pendingOf(ctxOf(graph, async () => ({ code: 0, stdout: "Usage: stakgraph [OPTIONS] [FILE_OR_DIR]... [COMMAND]", stderr: "", truncated: false, timedOut: false })));
    assert.deepEqual(old.ingest, []);
    assert.match(old.problem ?? "", /needs a newer stakgraph/);
    // With nothing waiting, the parser is not asked for at all.
    let asked = 0;
    await pendingOf(
      ctxOf({ ...graph, Repository: [{ url: B, head: "b1" }] }, async () => {
        asked++;
        return { code: 0, stdout: "", stderr: "", truncated: false, timedOut: false };
      }),
    );
    assert.equal(asked, 0);
  });
});

describe("how much a pass would parse", () => {
  it("reads each file's size from git's listing, and no submodule", () => {
    const listing = [
      "100644 blob 1111111111111111111111111111111111111111     120\tsrc/a.ts",
      "100644 blob 2222222222222222222222222222222222222222 3000000\tsrc/big data.json",
      "160000 commit 3333333333333333333333333333333333333333       -\tlib/sub",
      "100644 blob 4444444444444444444444444444444444444444      80\tnode_modules/dep/index.js",
      "",
    ].join("\0");
    assert.deepEqual([...filesIn(listing)], [
      ["src/a.ts", 120],
      ["src/big data.json", 3_000_000],
      ["node_modules/dep/index.js", 80],
    ]);
  });

  it("reads the parser's globs: ** any number of directories, * and ? within one", () => {
    const re = globRe("**/node_modules/**");
    for (const path of ["node_modules/x.js", "a/node_modules/b/c.js", "node_modules"]) assert.ok(re.test(path), path);
    for (const path of ["my_node_modules/x.js", "src/node_modules.ts"]) assert.ok(!re.test(path), path);
    assert.ok(globRe("*.lock").test("yarn.lock"));
    assert.ok(!globRe("*.lock").test("a/yarn.lock"));
    assert.ok(globRe("**/*.min.js").test("a/b/c.min.js"));
    assert.ok(globRe("src/?.ts").test("src/a.ts"));
    assert.ok(!globRe("src/?.ts").test("src/ab.ts"));
  });

  it("counts every file not left out and under the largest file parsed", () => {
    const files = new Map([
      ["src/a.ts", 100],
      ["src/b.png", 50],
      ["src/huge.json", 5_000],
      ["vendor/lib.go", 70],
    ]);
    assert.equal(parsedSize(files, ["**/vendor/**"], 1_000), 150);
    assert.equal(parsedSize(files, [], 10_000), 5_220);
  });
});

describe("a person's settings for a repository", () => {
  const at = (repo: string, fields: Partial<Index> = {}): Index => ({ ref_id: `ref-${repo}`, repo, ...fields });

  it("documents, indexes and describes no repository until a person says otherwise", () => {
    assert.deepEqual(statusOf("https://example.test/acme/a", undefined), { url: "https://example.test/acme/a", document: false, index: false, describe: false, features: false });
    assert.deepEqual(statusOf("https://example.test/acme/a", at("https://example.test/acme/a", { commit: "a1", nodes: 3, indexing: true, describe: true })), {
      url: "https://example.test/acme/a",
      document: false,
      index: true,
      describe: true,
      features: false,
      commit: "a1",
      nodes: 3,
    });
    // An index not turned on is not described, whatever was left on the node.
    assert.equal(statusOf("x", at("x", { describe: true })).describe, false);
    // Documented with no index: its Concept is written from its docs, not its code.
    assert.deepEqual(statusOf("x", at("x", { document: true, documented: "d1", documentInputs: "i.g", documentText: "t" })), { url: "x", document: true, index: false, describe: false, features: false, documented: "d1" });
  });

  it("names a repository's Concept `owner/repo`, the last two parts of its address", () => {
    assert.equal(conceptName("https://github.com/stakwork/strut"), "stakwork/strut");
    assert.equal(conceptName("https://github.com/stakwork/strut.git"), "stakwork/strut");
    assert.equal(conceptName("https://gitlab.example/acme/tools/app/"), "tools/app");
    assert.equal(conceptName("git@github.com:acme/app.git"), "acme/app");
    assert.equal(conceptName("file:///tmp/test/acme/app"), "acme/app");
  });

  it("takes for a scheduled run the first repository whose descriptions are on and not at its index's commit", () => {
    assert.equal(next([]), undefined);
    const on = { indexing: true } as const;
    const all = [
      at("https://example.test/acme/c", { ...on, describe: true, commit: "c1" }),
      at("https://example.test/acme/b", { ...on, describe: true, commit: "b2", described: "b1" }),
      at("https://example.test/acme/a", { ...on, commit: "a1" }), // descriptions off
      at("https://example.test/acme/d", { ...on, describe: true, commit: "d1", described: "d1" }), // described at its commit
      at("https://example.test/acme/e", { ...on, describe: true }), // not indexed yet
      at("https://example.test/acme/f", { describe: true, commit: "f1" }), // index turned off
      at("https://example.test/acme/a2", { ...on, describe: true, commit: "g2", described: "g1", describing: "g2" }), // a run died at this commit
    ];
    assert.equal(next(all), "https://example.test/acme/b");
    assert.equal(next(all.filter((i) => !i.repo.endsWith("/b"))), "https://example.test/acme/c");
    assert.equal(next(all.filter((i) => !/\/[bc]$/.test(i.repo))), undefined);
  });

  it("says what a first pass costs from how many files it describes: $0.02 a file, to the cent", () => {
    assert.equal(estimate(0), 0);
    assert.equal(estimate(8), 0.16, "this package's 8 files, which cost $0.149");
    assert.equal(estimate(265), 5.3, "stakwork/stadeum's 265, which cost $4.06");
    assert.equal(estimate(1_841), 36.82, "stakwork/strut's 1,841, which cost $39.57");
  });
});

describe("what the model is asked to describe", () => {
  const SOURCE = ["export function a() {", "  return 1;", "}", "", "export function b() {", "  return 2;", "}", ""].join("\n");
  const held = (type: string, name: string, start: number, end: number, more: Record<string, unknown> = {}): Have => ({
    ref_id: `ref-${name}`,
    type,
    key: `key-${name}`,
    props: { name, path: "src/x.ts", start, end, hash: "h", ...more },
  });

  it("hands a file over whole when it fits, every line numbered", () => {
    assert.deepEqual(windows(SOURCE, 1000), [{ first: 1, last: 7, text: "1\texport function a() {\n2\t  return 1;\n3\t}\n4\t\n5\texport function b() {\n6\t  return 2;\n7\t}" }]);
    assert.deepEqual(windows("", 1000), []);
  });

  it("cuts a long file at line ends into pieces that leave nothing out", () => {
    const pieces = windows(SOURCE, 45)!;
    assert.ok(pieces.length > 1);
    assert.equal(pieces[0]!.first, 1);
    assert.equal(pieces.at(-1)!.last, 7);
    for (const [i, piece] of pieces.entries()) {
      assert.ok(piece.text.length <= 45, `a piece of ${piece.text.length} characters`);
      if (i) assert.equal(piece.first, pieces[i - 1]!.last + 1, "the next piece starts on the next line");
    }
    assert.equal(pieces.map((piece) => piece.text).join("\n"), windows(SOURCE, 1000)![0]!.text);
  });

  it("hands over no file with a line longer than a piece: that is not code a person wrote", () => {
    assert.equal(windows(`const x = "${"a".repeat(200)}";\n`, 100), undefined);
  });

  it("asks for the file with its first piece, and for each thing with the piece it starts in", () => {
    const file = held("CodeFile", "x.ts", 0, 0);
    const stale = [held("CodeFunction", "b", 5, 7), file, held("CodeFunction", "a", 1, 3), held("CodeClass", "Shape", 5, 6, { kind: "trait" }), held("CodeEndpoint", "/users", 6, 6, { verb: "GET" })];
    const whole = asks(stale, { first: 1, last: 7, text: "" }, true);
    assert.deepEqual(
      whole.map((a) => `${a.n}. ${a.what}`),
      ["0. the file as a whole", "1. function `a` (lines 1 to 3)", "2. interface `Shape` (lines 5 to 6)", "3. function `b` (lines 5 to 7)", "4. endpoint `GET /users` (lines 6 to 6)"],
    );
    // In two pieces: the file once, each thing once.
    assert.deepEqual(asks(stale, { first: 1, last: 4, text: "" }, true).map((a) => a.node.props["name"]), ["x.ts", "a"]);
    assert.deepEqual(asks(stale, { first: 5, last: 7, text: "" }, false).map((a) => `${a.n} ${a.node.props["name"]}`), ["1 Shape", "2 b", "3 /users"]);
    // Nothing stale in a piece: nothing to ask, and so no call.
    assert.deepEqual(asks([held("CodeFunction", "b", 5, 7)], { first: 1, last: 4, text: "" }, true), []);
  });

  it("puts the page's words first, then the file, then what is asked", () => {
    const window = windows(SOURCE, 1000)![0]!;
    const prompt = promptFor({ instructions: "  Say what it is for.  ", url: URL_, path: "src/x.ts", lines: 7, window, pieces: 1, asks: asks([held("CodeFunction", "a", 1, 3)], window, true) });
    assert.ok(prompt.startsWith("Say what it is for.\n"));
    assert.match(prompt, /\nFile: src\/x\.ts\. Each line starts with its number\.\n/);
    assert.match(prompt, /<file>\n1\texport function a\(\) \{\n[\s\S]*\n<\/file>/);
    assert.match(prompt, /by its number:\n1\. function `a` \(lines 1 to 3\)\n/);
    // A piece of a longer file says which lines it is; and with no page there is still something to go by.
    const part = promptFor({ instructions: "", url: URL_, path: "src/x.ts", lines: 70, window: { first: 31, last: 60, text: "31\tx" }, pieces: 3, asks: [] });
    assert.match(part, /File: src\/x\.ts, lines 31 to 60 of 70\./);
    assert.match(part, /^Describe each item in one plain sentence/);
  });

  it("describes files, functions, classes, data types, endpoints and pages, and no request or test", () => {
    assert.deepEqual(Object.keys(DESCRIBED).sort(), ["CodeClass", "CodeDataModel", "CodeEndpoint", "CodeFile", "CodeFunction", "CodePage"]);
  });

  it("puts every type in the `code` domain and out of untyped search, so code is found only when it is asked for", async () => {
    for (const type of [...TYPES, "CodeIndex", "CodeChange"]) {
      const yaml = await readFile(join(HERE, "graph", `${type}.yaml`), "utf8");
      assert.match(yaml, /^domain: code$/m, type);
      // Every type of the domain, or an untyped search still reads its index.
      assert.match(yaml, /^untyped_search: false$/m, type);
      // An index of git: a deleted node is gone, not hidden.
      assert.match(yaml, /^erase_on_delete: true$/m, type);
    }
  });

  it("has search read the description of every type that gets one: strut searches a type's `index` fields and no others", async () => {
    for (const type of TYPES) {
      const yaml = await readFile(join(HERE, "graph", `${type}.yaml`), "utf8");
      const index = /^index: \[(.*)\]$/m.exec(yaml)?.[1]?.split(",").map((f) => f.trim()) ?? [];
      assert.equal(index.includes("description"), type in DESCRIBED, `${type}: index [${index.join(", ")}]`);
      assert.equal(/^  description: \?string$/m.test(yaml), type in DESCRIBED, `${type} declares a description`);
      assert.deepEqual(index.slice(0, 2), ["name", "words"], `${type}: index [${index.join(", ")}]`);
      assert.match(yaml, /^  words: \?string$/m, `${type} declares words`);
    }
  });

  it("writes a name as the words in it, so a search finds it by any of them", () => {
    assert.equal(wordsOf("subscriptionIdOf"), "subscription id of");
    assert.equal(wordsOf("HTTPServer"), "http server");
    assert.equal(wordsOf("parseJSON2"), "parse json2");
    assert.equal(wordsOf("foo_bar"), "foo bar");
    assert.equal(wordsOf("Calculator.plus"), "calculator plus");
    assert.equal(wordsOf("/packages/subscriptions"), "packages subscriptions");
    assert.equal(wordsOf("follow-ups.ts"), "follow ups ts");
    assert.equal(wordsOf("Übersicht.öffnen"), "übersicht öffnen");
    // Nothing to add: one word, or a test's sentence already in words.
    assert.equal(wordsOf("double"), undefined);
    assert.equal(wordsOf("Double"), undefined);
    assert.equal(wordsOf("adds two numbers"), undefined);
    assert.equal(wordsOf(""), undefined);
    const want = wanted(URL_, PARSED);
    assert.equal(want.get(k("Function:src/a.ts:Calc.add"))?.data["words"], "calc add");
    assert.equal(want.get(k("Function:src/a.ts:run"))?.data["words"], undefined);
  });
});

describe("what the features sweep reads and writes", () => {
  const T = "2026-12-10T12:00:00Z";
  const at = (seconds: number) => new Date(Date.parse(T) + seconds * 1000).toISOString();

  it("lists the merged pull requests and the commits made straight to the branch since the checkpoint, oldest first, and stops reading at it", async () => {
    const calls: string[] = [];
    const filler = Array.from({ length: 96 }, (_, i) => ({ number: 100 + i, title: "old", merged_at: at(-9000 - i), updated_at: at(-9000 - i) }));
    const pulls = [
      { number: 12, title: "Twelve", merged_at: at(120), updated_at: at(180), merge_commit_sha: "m12", html_url: "https://github.com/acme/app/pull/12" },
      { number: 11, title: "Closed, never merged", merged_at: null, updated_at: at(120) },
      { number: 10, title: "Read already, at the checkpoint", merged_at: T, updated_at: at(60) },
      { number: 9, title: "Nine, at the checkpoint", merged_at: T, updated_at: at(30) },
      ...filler,
    ];
    pulls.splice(4, 0, { number: 8, title: "Eight, at the same second", merged_at: T, updated_at: at(10) });
    pulls.length = 100;
    const commits = [
      { sha: "m12", commit: { message: "Twelve (#12)", committer: { date: at(120) } } },
      { sha: "x2", commit: { message: "Part of a merged pull request", committer: { date: at(60) } } },
      { sha: "x1", commit: { message: "Straight to main\n\nWith a body", committer: { date: at(60) } }, html_url: "https://github.com/acme/app/commit/x1" },
      { sha: "x0", commit: { message: "Read already", committer: { date: T } } },
    ];
    const gh: GitHub = {
      owner: "acme",
      repo: "app",
      async get(path, query) {
        calls.push(`${path}${query ? ` ${JSON.stringify(query)}` : ""}`);
        if (path === "/pulls") return query?.["page"] === 1 ? pulls : [];
        if (path === "/commits") return commits;
        if (path === "/commits/x1/pulls") return [];
        if (path === "/commits/x2/pulls") return [{ number: 3, merged_at: at(-50) }];
        throw new Error(`not asked for: ${path}`);
      },
    };
    const found = await changesSince(gh, T, ["#10", "x0"]);
    assert.deepEqual(
      found.map((c) => `${c.kind} ${c.id} ${c.title}`),
      ["pull_request #8 Eight, at the same second", "pull_request #9 Nine, at the checkpoint", "commit x1 Straight to main", "pull_request #12 Twelve"],
    );
    assert.deepEqual(found[2], { kind: "commit", id: "x1", sha: "x1", title: "Straight to main", url: "https://github.com/acme/app/commit/x1", at: at(60) });
    assert.deepEqual(found[3], { kind: "pull_request", id: "#12", number: 12, title: "Twelve", url: "https://github.com/acme/app/pull/12", at: at(120) });
    assert.deepEqual(calls, [
      `/pulls {"state":"closed","sort":"updated","direction":"desc","per_page":100,"page":1}`,
      `/commits {"since":"${new Date(T).toISOString()}","per_page":100,"page":1}`,
      "/commits/x2/pulls",
      "/commits/x1/pulls",
    ], "one page of pull requests: its last one was updated before the checkpoint; a merge commit is known without asking");
  });

  it("asks about no commit merged in from a branch: the merge that brought it is its change", async () => {
    const calls: string[] = [];
    const commit = (sha: string, parents: string[], seconds: number) => ({ sha, parents: parents.map((p) => ({ sha: p })), commit: { message: sha, committer: { date: at(seconds) } }, html_url: `https://github.com/acme/app/commit/${sha}` });
    // The head merges #12's branch (b1, b2), and x1 went straight to main before it.
    const commits = [commit("m12", ["x1", "b2"], 120), commit("b2", ["b1"], 90), commit("x1", ["x0"], 80), commit("b1", ["x0"], 70), commit("x0", [], 10)];
    const gh: GitHub = {
      owner: "acme",
      repo: "app",
      async get(path) {
        calls.push(path);
        if (path === "/pulls") return [{ number: 12, title: "Twelve", merged_at: at(120), updated_at: at(120), merge_commit_sha: "m12" }];
        if (path === "/commits") return commits;
        if (path.endsWith("/pulls")) return [];
        throw new Error(`not asked for: ${path}`);
      },
    };
    const found = await changesSince(gh, T, []);
    assert.deepEqual(found.map((c) => c.id), ["x0", "x1", "#12"]);
    assert.deepEqual(calls, ["/pulls", "/commits", "/commits/x1/pulls", "/commits/x0/pulls"], "b1 and b2 come with #12's merge");
  });

  it("asks for no comments a pull request says it has none of", async () => {
    const calls: string[] = [];
    const gh: GitHub = {
      owner: "acme",
      repo: "app",
      async get(path) {
        calls.push(path);
        if (path === "/pulls/7") return { number: 7, title: "Seven", body: "", user: { login: "ada" }, comments: 0, review_comments: 0, html_url: "https://github.com/acme/app/pull/7" };
        return [];
      },
    };
    const { files } = await changeText(gh, { kind: "pull_request", id: "#7", number: 7, title: "Seven", url: "", at: T });
    assert.deepEqual(files, []);
    assert.deepEqual(calls.sort(), ["/pulls/7", "/pulls/7/commits", "/pulls/7/files", "/pulls/7/reviews"]);
  });

  it("passes upkeep by with no model call: stakgraph's patterns, case-blind", async () => {
    assert.equal(upkeep("chore: tidy the scripts"), "^chore:");
    assert.equal(upkeep("Bump lodash from 4.17.20 to 4.17.21"), "^bump");
    assert.equal(upkeep("Fix a typo in the README"), "typo");
    assert.equal(upkeep("Update the dependabot config"), "dependabot");
    assert.equal(upkeep("docs: how to run it"), "^docs:");
    assert.equal(upkeep("ci: cache yarn"), "^ci:");
    assert.equal(upkeep("Add a shopping cart"), undefined);
    assert.equal(upkeep("Add a shopping cart", ["cart"]), "cart");
    const yaml = await readFile(join(HERE, "workflows", "feature-change.yaml"), "utf8");
    assert.equal(/^  skip: (.+)$/m.exec(yaml)?.[1], JSON.stringify(SKIP).replace(/,/g, ", "), "the workflow's param is the default");
  });

  it("names a feature with its repository, once, so it never lands on another Concept", () => {
    assert.equal(featureName("Real-time Chat", "stakwork/sphinx"), "Real-time Chat (stakwork/sphinx)");
    assert.equal(featureName("Real-time Chat (stakwork/sphinx)", "stakwork/sphinx"), "Real-time Chat (stakwork/sphinx)", "not twice when the model added it");
    assert.equal(featureName("  Jobs \n", "stakwork/strut"), "Jobs (stakwork/strut)");
    assert.equal(featureName("", "stakwork/strut"), "");
    assert.equal(bareName("Jobs (stakwork/strut)", "stakwork/strut"), "Jobs");
    assert.equal(bareName("Jobs", "stakwork/strut"), "Jobs");
  });

  it("aims for more features the more files a repository has, as stakgraph does", () => {
    assert.deepEqual(sizeOf(30), { size: "small", min: 2, max: 5 });
    assert.deepEqual(sizeOf(31), { size: "medium", min: 4, max: 10 });
    assert.deepEqual(sizeOf(200), { size: "medium", min: 4, max: 10 });
    assert.deepEqual(sizeOf(201), { size: "large", min: 6, max: 15 });
    // A person's choice moves it one step either way.
    assert.deepEqual(sizeOf(30, "fewer"), { size: "small", min: 1, max: 3 });
    assert.deepEqual(sizeOf(30, "more"), { size: "small", min: 4, max: 10 });
    assert.deepEqual(sizeOf(201, "fewer"), { size: "large", min: 4, max: 10 });
    assert.deepEqual(sizeOf(201, "more"), { size: "large", min: 10, max: 25 });
  });

  it("gives each feature a short id the model answers with, one each", () => {
    assert.deepEqual(idsOf(["Shopping Cart", "Shopping-Cart", "Ümlaut Ärger", "!!"]), ["shopping-cart", "shopping-cart-2", "ümlaut-ärger", "feature"]);
  });

  it("keeps where the sweep has read to: the newest time read, and what was read at exactly that time", () => {
    const cp = { swept: "2026-12-10T12:00:00Z", ids: ["#10"] };
    assert.equal(isRead(cp, { at: at(-1), id: "#9" }), true);
    assert.equal(isRead(cp, { at: "2026-12-10T12:00:00.000Z", id: "#10" }), true, "the same time, written either way");
    assert.equal(isRead(cp, { at: T, id: "#11" }), false);
    assert.equal(isRead(cp, { at: at(1), id: "#12" }), false);
    assert.equal(isRead({ ids: [] }, { at: T, id: "#1" }), false);
    assert.deepEqual(advance(cp, { at: T, id: "#11" }), { swept: cp.swept, ids: ["#10", "#11"] });
    assert.deepEqual(advance(cp, { at: at(1), id: "#12" }), { swept: at(1), ids: ["#12"] });
    assert.deepEqual(advance(cp, { at: at(-1), id: "#9" }), cp, "never back");
  });

  it("keeps the last themes, each once, the newest last", () => {
    assert.deepEqual(withThemes(["jwt", "redis"], ["oauth", "jwt", " "]), ["redis", "oauth", "jwt"]);
    assert.deepEqual(withThemes(["a", "b", "c"], ["d"], 3), ["b", "c", "d"]);
  });

  it("reads each feature's text as written from the CodeIndex: `<name>@<hash>`", () => {
    assert.deepEqual([...stamps(["Chat (a/b)@1f2e", "Mail @home (a/b)@99", "bad"])], [["Chat (a/b)", "1f2e"], ["Mail @home (a/b)", "99"]]);
    assert.deepEqual([...stamps(undefined)], []);
  });

  it("hands the first list's agent the repository's Concept and what its index knows, as a start", () => {
    const prompt = listPromptFor({
      repository: "acme/shop",
      url: "https://github.com/acme/shop",
      concept: { description: "A small shop", docs: "Sells things." },
      files: [{ path: "src/z.ts" }, { path: "src/cart.ts", description: "Holds the cart" }],
      endpoints: [{ path: "src/api.ts", name: "/cart", verb: "GET", description: "Reads the cart" }],
      pages: [],
    });
    assert.match(prompt, /^Repository: acme\/shop \(https:\/\/github\.com\/acme\/shop\)\nYour working directory is a checkout of it/);
    assert.match(prompt, /^It is a small repository: 2 files in its code index\. Aim for 2 to 5 features\.$/m);
    assert.match(prompt, /<concept>\nA small shop\n\nSells things\.\n<\/concept>/);
    assert.match(prompt, /<files>\nsrc\/cart\.ts — Holds the cart\nsrc\/z\.ts\n<\/files>/, "by path, each with its description");
    assert.match(prompt, /<endpoints>\nGET \/cart \(src\/api\.ts\) — Reads the cart\n<\/endpoints>/);
    assert.doesNotMatch(prompt, /<pages>/, "none, so not listed");
    assert.match(prompt, /each file's path relative to the repository's root\.$/);
    assert.match(listPromptFor({ repository: "a/b", url: "u", detail: "more", concept: {}, files: [{ path: "a.ts" }], endpoints: [], pages: [] }), /Aim for 4 to 10 features \(more than its size alone would give, as a person chose\)\./);
    // Too many to describe: paths alone; still too many: as many as fit, and how many more the checkout holds.
    const many = Array.from({ length: 600 }, (_, i) => ({ path: `src/f${i}.ts`, description: "d".repeat(200) }));
    const bare = listPromptFor({ repository: "a/b", url: "u", concept: {}, files: many, endpoints: [], pages: [] });
    assert.match(bare, /\nIts files:\n<files>\nsrc\/f0\.ts\n/);
    assert.doesNotMatch(bare, /ddddd/);
    assert.match(bare, /Aim for 6 to 15 features/);
    const huge = listPromptFor({ repository: "a/b", url: "u", concept: {}, files: Array.from({ length: 40_000 }, (_, i) => ({ path: `src/a/long/path/${String(i).padStart(5, "0")}.ts` })), endpoints: [], pages: [] });
    assert.ok(huge.length <= 40_000, `${huge.length} characters`);
    const shown = (huge.match(/^src\/a\/long\/path\/\d+\.ts$/gm) ?? []).length;
    assert.ok(shown > 1000, `${shown} shown`);
    assert.match(huge, new RegExp(`^\\(and ${40_000 - shown} more: the checkout holds them\\)$`, "m"));
    assert.match(huge, /relative to the repository's root\.$/, "and still the task, last");
  });

  it("asks about a change with the features by id and how many changes each has, and the newest themes first", () => {
    const prompt = changePromptFor({
      instructions: "Sort it.",
      repository: "acme/shop",
      features: [
        { id: "shopping-cart", name: "Shopping Cart", description: "People fill a cart.", changes: 1 },
        { id: "gift-cards", name: "Gift Cards", description: "People pay with gift cards.", changes: 3 },
      ],
      themes: ["cart", "payments"],
      change: "# Pull request #2: Gift cards\n",
    });
    assert.ok(prompt.startsWith("Sort it.\n"));
    assert.match(prompt, /## Current features\n\n- \*\*Shopping Cart\*\* \(`shopping-cart`\): People fill a cart\. \[1 change\]\n- \*\*Gift Cards\*\* \(`gift-cards`\): People pay with gift cards\. \[3 changes\]\n/);
    assert.match(prompt, /## Recent technical themes \(the last 2, newest first\)\n\npayments, cart\n/);
    assert.match(prompt, /\n# Pull request #2: Gift cards\n\nSort this change/);
    const empty = changePromptFor({ instructions: "", repository: "a/b", features: [], themes: [], change: "x" });
    assert.match(empty, /No features yet\./);
    assert.match(empty, /No themes yet\./);
    assert.match(empty, /^Decide which of the repository's features/, "something to go by with no Concept");
  });

  it("reads an answer against the features it was given: an id it was not given is passed by, a feature it starts that is there already is added to", () => {
    const features = [
      { id: "shopping-cart", name: "Shopping Cart (acme/shop)" },
      { id: "search", name: "Search (acme/shop)" },
    ];
    const d = decisionOf(
      {
        actions: ["add", "create"],
        existing: ["shopping-cart", "made-up"],
        create: [{ name: "Gift Cards", description: " People pay\nwith gift cards. " }, { name: "Search", description: "Finds things" }, { name: "Gift Cards (acme/shop)", description: "Again" }],
        update: [{ id: "search", description: "Finds things, fast" }, { id: "nope", description: "x" }],
        themes: ["payments", " "],
        summary: " Adds gift cards. ",
        reasoning: "r",
        declarations: [{ file: "src/gift.ts", names: ["redeem", "balance"] }, { file: "src/x.ts", names: [] }],
      },
      features,
      "acme/shop",
    );
    assert.deepEqual(d, {
      touch: ["Shopping Cart (acme/shop)", "Search (acme/shop)"],
      create: [{ name: "Gift Cards (acme/shop)", description: "People pay with gift cards." }],
      update: [{ name: "Search (acme/shop)", description: "Finds things, fast" }],
      themes: ["payments"],
      summary: "Adds gift cards.",
      declarations: ["src/gift.ts: redeem, balance"],
    });
    // Ids without `add` are not added to; `ignore` adds and creates nothing.
    assert.deepEqual(decisionOf({ actions: ["ignore"], existing: ["search"], create: [{ name: "X", description: "y" }], update: [], themes: [], summary: "s", reasoning: "r" }, features, "acme/shop")?.touch, []);
    assert.equal(decisionOf({ text: "no" }, features, "acme/shop"), undefined, "not an answer");
    assert.equal(decisionOf(undefined, features, "acme/shop"), undefined);
  });

  it("hands the model a pull request's title, body, files with their patches cut at 100 lines, reviews, comments and commits, and a commit's message and files", () => {
    const patch = Array.from({ length: 150 }, (_, i) => `+line ${i}`).join("\n");
    const text = pullRequestText({
      pr: { number: 7, title: "Add a cart", body: "It adds a cart.", user: { login: "ada" }, merged_at: T, merged_by: { login: "bob" }, head: { ref: "cart" }, base: { ref: "main" }, additions: 150, deletions: 0, changed_files: 2, html_url: "https://github.com/acme/shop/pull/7" },
      files: [{ filename: "src/cart.ts", status: "added", additions: 150, deletions: 0, patch }, { filename: "logo.png", status: "added" }],
      reviews: [{ user: { login: "bob" }, state: "APPROVED", body: "Looks right." }, { user: { login: "cy" }, state: "COMMENTED", body: "a note" }],
      reviewComments: [{ user: { login: "bob" }, path: "src/cart.ts", line: 3, body: "Why?" }],
      comments: [{ user: { login: "ada" }, body: "Because." }],
      commits: [{ sha: "abcdef123", commit: { author: { name: "Ada" }, message: "Add a cart\n\nlong body" } }],
    });
    assert.match(text, /^# Pull request #7: Add a cart\n/);
    assert.match(text, /## Description\n\nIt adds a cart\./);
    assert.match(text, /\+line 99\n… 50 more lines\n```/, "a patch cut at 100 lines");
    assert.doesNotMatch(text, /\+line 100\n/);
    assert.match(text, /### logo\.png\n\nadded, \+0 -0\n\n\(no patch: a binary file, or too large\)/);
    assert.match(text, /@bob, approved:\n> Looks right\./);
    assert.doesNotMatch(text, /a note/, "a review that only commented is in the comments, not the reviews");
    assert.match(text, /@bob on src\/cart\.ts, line 3:\n> Why\?/);
    assert.match(text, /@ada:\n> Because\./);
    assert.match(text, /- abcdef1 Ada: Add a cart$/m);
    const commit = commitText({ sha: "0123456789", html_url: "u", commit: { message: "Fix search\n\nRanks by title first.", author: { name: "Ada", date: T } }, files: [{ filename: "src/search.ts", status: "modified", additions: 1, deletions: 1, patch: "-a\n+b" }], stats: { additions: 1, deletions: 1 } });
    assert.match(commit, /^# Commit 0123456: Fix search\n/);
    assert.match(commit, /## Message\n\nRanks by title first\./);
    assert.match(commit, /### src\/search\.ts\n\nmodified, \+1 -1\n\n```diff\n-a\n\+b\n```/);
  });

  it("reads GitHub repositories only, by their owner and name", () => {
    assert.deepEqual(githubRepo("https://github.com/stakwork/strut"), { owner: "stakwork", repo: "strut" });
    assert.deepEqual(githubRepo("https://github.com/stakwork/strut.git"), { owner: "stakwork", repo: "strut" });
    assert.equal(githubRepo("https://gitlab.com/acme/app"), undefined);
    assert.equal(githubRepo("file:///tmp/acme/app"), undefined);
  });

  it("sends the run's token to GitHub's own API only, never to another address", async () => {
    const sent: Array<[string, string | undefined]> = [];
    const ctx: Ctx = {
      services: {
        http: async (url, opts) => (sent.push([new URL(url).origin, opts?.headers?.["authorization"]]), { status: 200, ok: true, headers: {}, body: {} }),
        secrets: { get: async () => undefined, git: async () => "person-token" },
      },
    };
    for (const api of [undefined, "https://api.github.com/", "https://api.github.com.evil.test", "http://127.0.0.1:9", "https://evil.test/api.github.com"]) {
      await (await githubApi(ctx, "https://github.com/acme/app", api))!.get("");
    }
    assert.deepEqual(sent, [
      ["https://api.github.com", "Bearer person-token"],
      ["https://api.github.com", "Bearer person-token"],
      ["https://api.github.com.evil.test", undefined],
      ["http://127.0.0.1:9", undefined],
      ["https://evil.test", undefined],
    ]);
    assert.equal(isGitHubApi("http://api.github.com"), false, "not over plain http");
    assert.equal(isGitHubApi("not an address"), false);
  });

  it("reads the first list's files by the names of the features, whatever a name or a path holds", () => {
    const names = ["Mail (a/b)", "Mail @home (a/b)"];
    const got = firstLists(["Mail (a/b)@src/mail.ts", "Mail @home (a/b)@src/@types/home.ts", "Gone (a/b)@src/x.ts"], names);
    assert.deepEqual([...got].map(([n, p]) => [n, [...p]]), [["Mail (a/b)", ["src/mail.ts"]], ["Mail @home (a/b)", ["src/@types/home.ts"]]]);
  });

  it("weighs a feature's files as stakgraph does: the share of its changes that touched each, higher when its write-up names it, and 1 for its first list's", () => {
    const w = importances({
      docs: "The cart lives in `src/cart.ts`; totals are in totals.ts.",
      history: [["src/cart.ts", "src/price.ts"], ["src/cart.ts"], ["src/lib/totals.ts", "src/cart.ts"], ["src/cart.ts"]],
      listed: ["src/checkout.ts"],
    });
    assert.deepEqual(Object.fromEntries(w), {
      "src/cart.ts": 1, // named, and every change touched it: 0.5 + 1 × 0.5
      "src/price.ts": 0.1225, // a quarter of the changes, not named: 0.25 × 0.49
      "src/lib/totals.ts": 0.625, // named by its file's name: 0.5 + 0.25 × 0.5
      "src/checkout.ts": 1, // its first list's
    });
    assert.equal(namedIn("src/a/b.ts", "see a/b.ts"), true);
    assert.equal(namedIn("src/a/b.ts", "see c.ts"), false);
    assert.equal(namedIn("src/a/b.ts", ""), false);
  });

  it("hands the model a feature's whole history, or its first 8 and last 100 changes, oldest first, and its write-up when it has one", () => {
    const change = (n: number): Past => ({ kind: "pull_request", number: n, title: `Change ${n}`, at: new Date(Date.UTC(2026, 0, 1) + n * 3_600_000).toISOString(), summary: `Did ${n}.`, files: [`src/f${n}.ts`], declarations: [] });
    const short = summaryPromptFor({
      instructions: "Write it up.",
      repository: "acme/shop",
      name: "Cart",
      description: "People fill a cart.",
      docs: "",
      history: [change(2), { kind: "commit", sha: "abcdef123", title: "Fix it", at: "2026-01-01T00:30:00Z", summary: "Fixed.", files: [], declarations: ["src/a.ts: fix"] }, change(1)],
    });
    assert.match(short, /^Write it up\.\n\nRepository: acme\/shop\nFeature: Cart\nDescription: People fill a cart\.\nChanges in its history: 3 \(2 pull requests, 1 commit\)\n/);
    assert.match(short, /## Its whole history, oldest first\n\n### Commit abcdef1: Fix it\n\*\*Committed\*\*: 2026-01-01\n\*\*Summary\*\*: Fixed\.\n\*\*New declarations\*\*: src\/a\.ts: fix\n\n### Pull request #1: Change 1\n/);
    assert.doesNotMatch(short, /Its write-up now/);
    assert.match(short, /Write this feature's write-up from its history\.$/);
    const long = summaryPromptFor({ instructions: "", repository: "acme/shop", name: "Cart", description: "d", docs: "It is a cart.", history: Array.from({ length: 120 }, (_, i) => change(i + 1)) });
    assert.match(long, /## Its write-up now\n\nIt is a cart\.\n\n---/);
    assert.match(long, /Changes in its history: 120 \(120 pull requests, 0 commits\)/);
    assert.match(long, /The first 8 and the last 100 changes of its history, oldest first/);
    assert.match(long, /### Pull request #8: Change 8\n[^#]*\n---\n\*\*\[A gap in the history[^\n]*\n---\n\n### Pull request #21: Change 21\n/);
    assert.doesNotMatch(long, /#20: Change 20\n/);
    assert.match(long, /Update this feature's write-up from its history, or answer `unchanged: true` when it still holds\.$/);
  });

  it("gives the first list's agent read tools only: no shell, and nothing that writes", async () => {
    const yaml = await readFile(join(HERE, "workflows", "features.yaml"), "utf8");
    const tools = /toolFilter: \[([^\]]*)\]/.exec(yaml)?.[1]?.split(",").map((t) => t.trim()) ?? [];
    assert.deepEqual(tools.sort(), ["file_summary", "fulltext_search", "repo_overview"], "a filter that names none would give it every tool");
  });

  it("asks for each write-up in a workflow of its own, where its retry and onError apply, and reads the Feature Docs Concept whole", async () => {
    const sweep = await readFile(join(HERE, "workflows", "feature-sweep.yaml"), "utf8");
    assert.match(sweep, /name: Feature Docs/);
    assert.match(sweep, /concurrency: 4\n\s+body:\n\s+id: feature\n\s+type: subflow\n\s+config:\n\s+workflow: feature-docs/);
    assert.equal(sweep.trim().split(/\n  - id: /).at(-1)!.split("\n")[0], "links", "links is the sweep's last step");
    const docs = await readFile(join(HERE, "workflows", "feature-docs.yaml"), "utf8");
    assert.match(docs, /type: llm[\s\S]*options:\n\s+retry: \{ max: 1/);
    const page = (await readFile(join(HERE, "concepts", "Feature Docs.md"), "utf8")).replace(/^---\n[\s\S]*?\n---\n/, "");
    assert.ok(page.length <= 6000, `a Concept's default read takes it whole: ${page.length} characters`);
    assert.match(page, /At most 6,000 characters/);
  });

  it("reads the Sorting Changes Concept whole, though it is longer than a Concept's default read", async () => {
    const page = await readFile(join(HERE, "concepts", "Sorting Changes.md"), "utf8");
    const docs = page.replace(/^---\n[\s\S]*?\n---\n/, "");
    assert.ok(docs.length > 6000, `${docs.length} characters`);
    const yaml = await readFile(join(HERE, "workflows", "feature-change.yaml"), "utf8");
    const max = Number(/name: Sorting Changes\n\s+tool: ""\n\s+max: (\d+)/.exec(yaml)?.[1]);
    assert.ok(max >= docs.length, `read with max ${max}`);
  });

  it("says a repository's features: off until a person turns them on, never without its index, and how far they have come", () => {
    const at = (fields: Partial<Index>): Index => ({ ref_id: "r", repo: "x", ...fields });
    assert.equal(statusOf("x", at({ features: true })).features, false, "not without its index");
    const s = statusOf("x", at({ indexing: true, features: true, swept: T, sweptIds: ["#1"], sweptHead: "h", themes: ["a"], featureText: ["A (a/b)@1", "B (a/b)@2"], changesLeft: 3, featuresSpent: 0.25 }));
    assert.deepEqual(
      { features: s.features, feature_count: s.feature_count, swept: s.swept, changes_left: s.changes_left, features_spent: s.features_spent },
      { features: true, feature_count: 2, swept: T, changes_left: 3, features_spent: 0.25 },
    );
    for (const k of ["sweptIds", "sweptHead", "themes", "featureText", "swept_ids", "feature_text"]) assert.equal(k in s, false, k);
    assert.equal(statusOf("x", at({ indexing: true, features: true })).feature_count, undefined, "not listed yet");
  });
});

/** git on this machine with none of its own config: for the test's repository. */
const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    env: {
      ...process.env,
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_AUTHOR_NAME: "test",
      GIT_AUTHOR_EMAIL: "test@example.test",
      GIT_COMMITTER_NAME: "test",
      GIT_COMMITTER_EMAIL: "test@example.test",
    },
  }).trim();

const MATH_1 = `export function add(a: number, b: number): number {
  return a + b;
}

export function double(n: number): number {
  return add(n, n);
}

export function unused(): number {
  return 1;
}
`;

// Three lines above everything, `double` changed, `unused` gone, `triple` new.
const MATH_2 = `// Arithmetic.
// Kept small.

export function add(a: number, b: number): number {
  return a + b;
}

export function double(n: number): number {
  return add(n, n) + 0;
}

export function triple(n: number): number {
  return add(double(n), n);
}
`;

const CALC = `import { add, double } from "./math";

export interface Shape {
  area(): number;
}

export class Calculator {
  total = 0;

  plus(n: number): Calculator {
    this.total = add(this.total, n);
    return this;
  }

  twice(): Calculator {
    this.total = double(this.total);
    return this;
  }
}

export type Point = { x: number; y: number };
`;

// Two names strut's own comparison of identities would take for one. Its
// first line is what a workflow's template looks like, and is not one.
const NAMES = `// Not a template: {{ input.url }} and {{ nope.missing }}
export function fooBar(): number {
  return 1;
}

export function foo_bar(): number {
  return 2;
}
`;

const APP_1 = `import { double } from "./math";

export function run(n: number): number {
  return double(n) + 1;
}
`;

// `run` calls `triple` now, and `double` no more.
const APP_2 = `import { triple } from "./math";

export function run(n: number): number {
  return triple(n) + 1;
}
`;

/** What the stand-in model answers for a prompt it is handed: each block of tests adds its own, which says undefined for a prompt that is not its. */
const answerers: Array<(text: string) => unknown> = [];
/** An answer an agent gives: its `final_answer` tool called with it. */
const FINAL = Symbol("final answer");
const finalAnswer = (answer: unknown) => ({ [FINAL]: answer });
let standing = false;

/**
 * Stand in for every model strut builds, through its hook: the answer is the
 * first answerer's, as JSON, and an answerer that throws fails the call. A
 * key that is no one's, so nothing reaches a provider even if the stand-in
 * were skipped. Registered once: strut's hooks pile up, and the last wins.
 */
async function standIn(): Promise<void> {
  process.env["ANTHROPIC_API_KEY"] = "stand-in";
  delete process.env["ANTHROPIC_BASE_URL"];
  if (standing) return;
  standing = true;
  const { registerModelWrapper } = await from<any>("extensions.ts");
  const { mockModel } = await from<any>("privacy/testing/mock-model.ts");
  const model = mockModel({
    turns: [
      (prompt: Array<{ role: string; content: unknown }>) => {
        const text = prompt.map((m) => (typeof m.content === "string" ? m.content : (m.content as Array<{ text?: string }>).map((part) => part.text ?? "").join(""))).join("\n");
        for (const answer of answerers) {
          const out = answer(text) as Record<symbol, unknown> | undefined;
          if (out !== undefined && FINAL in out) return [{ type: "tool-call", toolCallId: "final", toolName: "final_answer", input: JSON.stringify(out[FINAL]) }];
          if (out !== undefined) return [{ type: "text", text: JSON.stringify(out) }];
        }
        throw new Error("the stand-in model has no answer for this prompt");
      },
    ],
  });
  registerModelWrapper(() => model);
}

/** A strut started in this process on a LadybugDB file in `root`, with this package installed from this directory as a box's admin installs it. */
async function startStrut(root: string, services?: Record<string, unknown>): Promise<any> {
  await standIn();
  const store = new (await from<any>("store.ts")).MemoryRunStore();
  const { createStrut } = await from<any>("createStrut.ts");
  const { openGraphBackend } = await from<any>("graph/backend.ts");
  const { PRIVATE_NAMESPACE } = await from<any>("graph/ladybug/namespaces.ts");
  const { GraphWorkspaceStore } = await from<any>("graph/workspace-store.ts");
  const graph = await openGraphBackend({ kind: "ladybug", path: join(root, "graph.lbug"), namespace: PRIVATE_NAMESPACE }, { embeddings: false });
  const strut = await createStrut({
    workspace: new GraphWorkspaceStore(graph, { materializeDir: join(root, "steps"), appsDir: join(root, "apps") }),
    dataDir: root,
    store,
    serveUi: false,
    enableChat: false,
    autoResume: false,
    orchestrator: false,
    builder: false,
    systemWorkflows: false,
    browserWorkflows: false,
    privacyWorkflows: false,
    mediaWorkflows: false,
    views: false,
    concepts: { personal: false, claims: false },
    stt: false,
    jamie: false,
    earnings: false,
    staff: false,
    worker: false,
    ...(services ? { services } : {}),
  });
  // Installed by a person, as a box's admin does: they own its workflows,
  // so its schedule runs as them. Strut trusts `x-strut-actor` only beside
  // its key, which is set for the install alone.
  const key = `key-${randomBytes(8).toString("hex")}`;
  process.env["STRUT_API_KEY"] = key;
  try {
    const res = await strut.app.request("/packages/install", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}`, "x-strut-actor": "root" },
      body: JSON.stringify({ ref: `file:${HERE}` }),
    });
    const body = await res.json();
    assert.equal(res.status, 201, JSON.stringify(body));
  } finally {
    delete process.env["STRUT_API_KEY"];
  }
  return strut;
}

describe("the package on a strut server", { skip: HAS_PARSER ? false : "no stakgraph with a `graph` command on PATH (set STAKGRAPH_BIN)" }, () => {
  let root: string;
  let work: string;
  let REPO: string;
  let strut: any;
  /** Every prompt the stand-in model was handed, as text: for descriptions, and for repositories' Concepts. */
  const prompts: string[] = [];
  const conceptPrompts: string[] = [];

  const commit = async (files: Record<string, string>, message: string): Promise<string> => {
    for (const [path, text] of Object.entries(files)) {
      await mkdir(dirname(join(work, path)), { recursive: true });
      await writeFile(join(work, path), text);
    }
    git(work, "add", "-A");
    git(work, "commit", "--quiet", "-m", message);
    return git(work, "rev-parse", "HEAD");
  };

  /** One step as a workflow of its own runs it, as a person. */
  const once = async (name: string, step: string, config: Record<string, unknown>) => {
    await strut.workspace.publishWorkflowByContent(`test/${name}`, `steps:\n  - id: s\n    type: ${step}\n    config: ${JSON.stringify(config)}\n`);
    const r = await strut.run(`test/${name}`, {}, { actor: "root", principal: "root" });
    assert.equal(r.status, "success", JSON.stringify(r.error));
    const out = r.output.s ?? r.output;
    assert.notEqual(typeof out, "string", String(out));
    return out;
  };
  const find = async (type: string, where: Record<string, unknown> = {}) =>
    (await once("find", "graph/find", { node_type: type, where, limit: 500 })).nodes as Array<{ ref_id: string; properties: Record<string, any> }>;
  /** Every node of the repository's index, one type after another: `once`
   *  publishes a workflow of one name, so its calls never run side by side. */
  const everything = async (types: string[] = TYPES) => {
    const out: Array<{ ref_id: string; properties: Record<string, any> }> = [];
    for (const type of types) out.push(...(await find(type, { repo: REPO })));
    return out;
  };
  const one = async (type: string, name: string) => {
    const found = (await find(type, { repo: REPO })).filter((n) => n.properties["name"] === name);
    assert.equal(found.length, 1, `${type} ${name}: ${found.length}`);
    return found[0]!;
  };
  /** The links out of a node, each `<EDGE> <target's name>`, sorted. */
  const out = async (type: string, name: string) => {
    const source = await one(type, name);
    const all = await everything();
    const nameOf = new Map(all.map((n) => [n.ref_id, n.properties["name"] as string]));
    const { edges } = await once("edges", "graph/graph-edges", { ref_ids: [source.ref_id], among: all.map((n) => n.ref_id) });
    return (edges as Array<{ source: string; target: string; edge_type: string }>)
      .filter((e) => e.source === source.ref_id)
      .map((e) => `${e.edge_type} ${nameOf.get(e.target)}`)
      .sort();
  };
  const setHead = async (head: string) => {
    const [repo] = await find("Repository", { url: REPO });
    await once("head", "graph/edit-node", { ref_id: repo!.ref_id, node_data: { head } });
  };
  const index = async (url = REPO) => (await find("CodeIndex", { repo: url }))[0]?.properties;
  /** The `describe` workflow on the repository, as a person: its last step's output. */
  const describeRepo = async () => {
    const r = await strut.run("stadeum/code-graph/describe", { url: REPO }, { actor: "root", principal: "root" });
    assert.equal(r.status, "success", JSON.stringify(r.error));
    return r.output as { files: number; left: number; calls: number; failed: number; described: number; cost: number };
  };
  /** The names strut's search finds for a word, among one type's nodes. */
  const search = async (q: string, type: string) => ((await once("search", "graph/graph-search", { q, type, limit: 50 })) as Array<{ name: string }>).map((hit) => hit.name).sort();
  /** The types of what a search finds for a word when it names no type, or names a domain. */
  const found = async (q: string, domains?: string) =>
    [...new Set(((await once("search", "graph/graph-search", { q, limit: 50, ...(domains ? { domains } : {}) })) as Array<{ node_type: string }>).map((hit) => hit.node_type))].sort();
  /** The names a search finds among one type's nodes when it is shown deleted ones too. */
  const withDeleted = async (q: string, type: string) =>
    ((await once("search", "graph/graph-search", { q, type, limit: 50, include_deleted: true })) as Array<{ name: string }>).map((hit) => hit.name).sort();
  const promptOf = (path: string) => prompts.find((p) => p.includes(`\nFile: ${path}.`)) ?? assert.fail(`no call for ${path}`);
  /** What a call asked for, as its numbered lines. */
  const askedIn = (prompt: string) => (prompt.split("Describe each of these, by its number:")[1] ?? "").trim().split("\n\n")[0]!.split("\n");
  /** The `check` workflow as its schedule runs it, as the person who owns
   *  it: what `ingest` answered for each repository it was handed. */
  const check = async () => {
    const r = await strut.run("stadeum/code-graph/check", {}, { actor: "root", principal: "root" });
    assert.equal(r.status, "success", JSON.stringify(r.error));
    return r.output as any[];
  };
  /** What `check` would hand to `ingest` now. */
  const pending = () => once("pending", "stadeum/code-graph/pending", {}) as Promise<{ ingest: string[]; forget: string[]; waiting?: number; problem?: string }>;

  before(async () => {
    delete process.env["STRUT_API_KEY"];
    root = await mkdtemp(join(tmpdir(), "strut-code-graph-test-"));
    work = join(root, "acme", "app");
    await mkdir(work, { recursive: true });
    git(root, "init", "--quiet", "--initial-branch=main", work);
    REPO = pathToFileURL(work).href;

    // The model that writes descriptions and repositories' Concepts: it
    // records what it was handed and answers each number it was asked with
    // what that number was, and each Concept with what it was written from.
    answerers.push((text) => {
      // A repository's Concept: what it was written from, and which call wrote it.
      if (text.includes("Write the repository's Concept")) {
        conceptPrompts.push(text);
        const name = /^Repository: (\S+)/m.exec(text)?.[1];
        const files = [...text.matchAll(/^<file path="([^"]+)">$/gm)].map((m) => m[1]).join(", ");
        const workspaces = /^Workspaces that include it: (.+)$/m.exec(text)?.[1];
        return { description: `About ${name}`, docs: `Written from ${files}.\n\nWorkspaces: ${workspaces}.\n\nCall ${conceptPrompts.length}.` };
      }
      if (!text.includes("Describe each of these, by its number:")) return undefined;
      prompts.push(text);
      const asked = [...(text.split("Describe each of these, by its number:")[1] ?? "").matchAll(/^(\d+)\. (.+)$/gm)];
      return { descriptions: asked.map((m) => ({ n: Number(m[1]), description: `About ${m[2]}` })) };
    });
    strut = await startStrut(root);
    // The box's repositories are another package's: its type, as far as this one reads it.
    await once("schema", "graph/create-schema", { type: "Repository", attributes: { url: "string", name: "string", head: "?string" }, key_spec: "url", title_key: "name" });
  });

  after(async () => {
    await strut?.close?.();
    if (root) await rm(root, { recursive: true, force: true });
  });

  it("installs whole: its types, its workflows and the schedule, and says it needs stakgraph", async () => {
    const { packages } = await (await strut.app.request("/packages")).json();
    const pkg = packages.find((p: any) => p.package === "stadeum/code-graph");
    assert.ok(pkg, "installed");
    assert.deepEqual(pkg.missing?.binaries ?? [], [], "stakgraph is on this machine's PATH");
    const { automations } = await (await strut.app.request("/automations")).json();
    assert.ok(automations.find((a: any) => a.package === "stadeum/code-graph"), "check's schedule is installed");
  });

  it("puts the Code Questions page under Job, and gives the job agent `indexes` to see what is indexed", async () => {
    const job = await once("job-page", "graph/graph-get", { node_type: "Concept", name: "Job", children: "PARENT_OF" });
    const kinds = (job.children ?? []).map((c: any) => c.name);
    assert.ok(kinds.includes("Code Questions"), `a kind of job: ${kinds.join(", ")}`);
    const meta = await strut.workspace.getWorkflowMetadata("job");
    const text: string = await strut.workspace.getWorkflowSource("job", meta.active);
    assert.match(text, /^\s+- stadeum\/code-graph\/indexes$/m, "on the job agent's tools");
  });

  it("has nothing to do while no repository has a head", async () => {
    assert.deepEqual(await pending(), { ingest: [], forget: [] });
    await once("repo", "graph/create-node", { node_type: "Repository", node_data: { url: REPO, name: "app" } });
    assert.deepEqual(await pending(), { ingest: [], forget: [] });
    assert.deepEqual(await check(), []);
  });

  let first: string;
  let refs: Record<string, string>;

  it("indexes a repository at its head: a node for each piece of code, where it is, and no text", async () => {
    first = await commit({ "src/math.ts": MATH_1, "src/calc.ts": CALC, "src/app.ts": APP_1, "src/names.ts": NAMES, "node_modules/dep/index.ts": "export function vendored() {}\n" }, "first");
    await setHead(first);
    assert.deepEqual(await pending(), { ingest: [], forget: [] }, "not until a person turns its index on");
    const skipped = await once("not-on", "stadeum/code-graph/ingest", { url: REPO });
    assert.deepEqual({ indexed: skipped.indexed, why: skipped.why }, { indexed: false, why: "its index is not turned on" });
    const on = await once("index-on", "stadeum/code-graph/settings", { repository: REPO, index: true });
    assert.deepEqual({ index: on.index, describe: on.describe }, { index: true, describe: false });
    assert.deepEqual(await pending(), { ingest: [REPO], forget: [] });
    const [result] = await check();
    assert.equal(result.indexed, true, JSON.stringify(result));
    assert.equal(result.commit, first);

    const files = await find("CodeFile", { repo: REPO });
    assert.deepEqual(files.map((n) => n.properties["path"]).sort(), ["src/app.ts", "src/calc.ts", "src/math.ts", "src/names.ts"], "node_modules is left out");
    const functions = await find("CodeFunction", { repo: REPO });
    assert.deepEqual(functions.map((n) => n.properties["name"]).sort(), ["Calculator.plus", "Calculator.twice", "add", "double", "fooBar", "foo_bar", "run", "unused"], "names that differ only by case or punctuation are two nodes");
    const double = await one("CodeFunction", "double");
    assert.equal(double.properties["path"], "src/math.ts");
    assert.equal(Number(double.properties["start"]), 5);
    assert.equal(Number(double.properties["end"]), 7);
    assert.equal(double.properties["code_id"], codeId(REPO, "Function:src/math.ts:double"));
    assert.match(double.properties["hash"], /^[0-9a-f]{16}$/);
    for (const key of Object.keys(double.properties)) assert.ok(!["body", "code", "text", "content"].includes(key), `no source text on a node: ${key}`);
    assert.equal((await one("CodeClass", "Calculator")).properties["kind"], "class");
    assert.equal((await one("CodeClass", "Shape")).properties["kind"], "trait");
    // The interface is one node, a trait; the parser reads it as a data type too.
    assert.deepEqual((await find("CodeDataModel", { repo: REPO })).map((n) => n.properties["name"]), ["Point"]);

    assert.deepEqual(await out("CodeFile", "math.ts"), ["CONTAINS add", "CONTAINS double", "CONTAINS unused"]);
    assert.deepEqual(await out("CodeFile", "app.ts"), ["CONTAINS run", "IMPORTS double"]);
    assert.deepEqual(await out("CodeFunction", "run"), ["CALLS double"]);
    assert.deepEqual(await out("CodeFunction", "double"), ["CALLS add"]);
    assert.deepEqual(await out("CodeFunction", "Calculator.twice"), ["CALLS double"]);

    const idx = await index();
    assert.equal(idx?.["commit"], first);
    assert.equal(Number(idx?.["node_count"]), result.nodes);
    assert.equal(Number(idx?.["link_count"]), result.links);
    assert.equal(result.changes.created, result.nodes);

    refs = Object.fromEntries(functions.map((n) => [n.properties["name"], n.ref_id]));
  });

  it("finds a function by the words in its name, not only by the whole name", async () => {
    assert.equal((await one("CodeFunction", "fooBar")).properties["words"], "foo bar");
    assert.equal((await one("CodeFunction", "double")).properties["words"] ?? undefined, undefined, "one word: nothing to add");
    assert.deepEqual(await search("foo bar", "CodeFunction"), ["fooBar", "foo_bar"]);
    // A method by its class's name.
    assert.deepEqual(await search("calculator", "CodeFunction"), ["Calculator.plus", "Calculator.twice"]);
  });

  it("has nothing to do again until the head moves", async () => {
    assert.deepEqual(await pending(), { ingest: [], forget: [] });
    assert.deepEqual(await check(), []);
    const again = await once("again", "stadeum/code-graph/ingest", { url: REPO, again: true });
    assert.equal(again.indexed, true);
    assert.deepEqual(again.changes, { created: 0, updated: 0, removed: 0, linked: 0, unlinked: 0 }, "a pass over the same commit writes nothing");
  });

  it("describes what the index holds, a file in a call, as the Code Descriptions page says to", async () => {
    // "lines" is the stand-in's word, in no name and no path: nothing is found by it yet.
    assert.deepEqual(await search("lines", "CodeFunction"), []);
    assert.deepEqual(await search("double", "CodeFunction"), ["double"], "found by its name");
    // A search that names no type leaves code out; one that names the domain finds it.
    assert.deepEqual((await found("double")).filter((type) => type.startsWith("Code")), []);
    assert.deepEqual(await found("double", "code"), ["CodeFunction"]);
    const out = await describeRepo();
    assert.deepEqual({ files: out.files, left: out.left, calls: out.calls, failed: out.failed, described: out.described }, { files: 4, left: 0, calls: 4, failed: 0, described: 15 }, JSON.stringify(out));
    assert.equal(prompts.length, 4, "one call for a file");

    const math = promptOf("src/math.ts");
    assert.match(math, /You are writing the descriptions in an index of a repository's code\./, "the page's words");
    assert.match(math, /\n5\texport function double\(n: number\): number \{\n/, "the file's text, each line numbered");
    assert.deepEqual(askedIn(math), ["0. the file as a whole", "1. function `add` (lines 1 to 3)", "2. function `double` (lines 5 to 7)", "3. function `unused` (lines 9 to 11)"]);
    assert.deepEqual(askedIn(promptOf("src/calc.ts")), [
      "0. the file as a whole",
      "1. interface `Shape` (lines 3 to 5)",
      "2. class `Calculator` (lines 7 to 19)",
      "3. function `Calculator.plus` (lines 10 to 13)",
      "4. function `Calculator.twice` (lines 15 to 18)",
      "5. data type `Point` (lines 21 to 21)",
    ]);

    assert.match(promptOf("src/names.ts"), /\n1\t\/\/ Not a template: \{\{ input\.url \}\} and \{\{ nope\.missing \}\}\n/, "code that looks like a template reaches the model as it is");

    const double = await one("CodeFunction", "double");
    assert.equal(double.properties["description"], "About function `double` (lines 5 to 7)");
    assert.equal(double.properties["described"], double.properties["hash"], "described at the text it is of");
    assert.equal((await one("CodeFile", "math.ts")).properties["description"], "About the file as a whole");
    assert.equal((await one("CodeClass", "Calculator")).properties["description"], "About class `Calculator` (lines 7 to 19)");

    // And a description is searched: a word that is only in them finds what they are on.
    assert.deepEqual(await search("lines", "CodeFunction"), ["Calculator.plus", "Calculator.twice", "add", "double", "fooBar", "foo_bar", "run", "unused"]);
    assert.deepEqual(await search("file", "CodeFile"), ["app.ts", "calc.ts", "math.ts", "names.ts"]);
    assert.deepEqual(await search("lines", "CodeClass"), ["Calculator", "Shape"]);
    assert.deepEqual(await search("math", "CodeFunction"), ["add", "double", "unused"], "and still by its path");

    // Described once: a second run finds nothing stale and asks nothing.
    assert.deepEqual(await describeRepo(), { files: 0, left: 0, calls: 0, failed: 0, described: 0, cost: 0 });
    assert.equal(prompts.length, 4);
  });

  it("writes only what a commit changed: moved code keeps its node, changed code is written again, gone code is deleted, and the links follow", async () => {
    const second = await commit({ "src/math.ts": MATH_2, "src/app.ts": APP_2 }, "second");
    await setHead(second);
    const [result] = await check();
    assert.equal(result.indexed, true, JSON.stringify(result));
    // triple is new; unused is gone; add and double moved (double changed too), math.ts and app.ts changed, run changed.
    assert.equal(result.changes.created, 1);
    assert.equal(result.changes.removed, 1);
    assert.equal(result.changes.updated, 5);

    const add = await one("CodeFunction", "add");
    assert.equal(add.ref_id, refs["add"], "the same node");
    assert.equal(Number(add.properties["start"]), 4, "three lines down");
    const double = await one("CodeFunction", "double");
    assert.equal(double.ref_id, refs["double"]);
    assert.equal((await find("CodeFunction", { repo: REPO })).some((n) => n.properties["name"] === "unused"), false);
    // Erased, not hidden: a read that shows deleted nodes finds nothing of it.
    assert.deepEqual(await withDeleted("unused", "CodeFunction"), []);
    assert.deepEqual(await withDeleted("double", "CodeFunction"), ["double"]);
    // Untouched files' nodes are as they were.
    assert.equal((await one("CodeFunction", "Calculator.plus")).ref_id, refs["Calculator.plus"]);

    assert.deepEqual(await out("CodeFunction", "triple"), ["CALLS add", "CALLS double"]);
    assert.deepEqual(await out("CodeFunction", "run"), ["CALLS triple"], "the call to double is gone");
    assert.deepEqual(await out("CodeFile", "math.ts"), ["CONTAINS add", "CONTAINS double", "CONTAINS triple"]);
    assert.deepEqual(await out("CodeFile", "app.ts"), ["CONTAINS run", "IMPORTS triple"]);
    assert.deepEqual(await out("CodeFunction", "Calculator.twice"), ["CALLS double"]);
    assert.equal((await index())?.["commit"], second);
    // run → triple in, run → double out; app.ts imports triple, not double; math.ts contains triple; triple's two calls.
    assert.equal(result.changes.unlinked, 2);
  });

  it("describes again only what the commit changed", async () => {
    prompts.length = 0;
    const out = await describeRepo();
    assert.deepEqual({ files: out.files, left: out.left }, { files: 2, left: 0 }, JSON.stringify(out));
    assert.equal(prompts.length, 2, "math.ts and app.ts: calc.ts and names.ts did not change");
    // `add` only moved, so it keeps its description and is not asked about.
    assert.deepEqual(askedIn(promptOf("src/math.ts")), ["0. the file as a whole", "1. function `double` (lines 8 to 10)", "2. function `triple` (lines 12 to 14)"]);
    assert.deepEqual(askedIn(promptOf("src/app.ts")), ["0. the file as a whole", "1. function `run` (lines 3 to 5)"]);
    const add = await one("CodeFunction", "add");
    assert.equal(add.properties["description"], "About function `add` (lines 1 to 3)", "as it was written at the first commit");
    assert.equal(add.properties["described"], add.properties["hash"]);
    assert.equal((await one("CodeFunction", "triple")).properties["description"], "About function `triple` (lines 12 to 14)");
    assert.equal((await one("CodeFunction", "double")).properties["description"], "About function `double` (lines 8 to 10)");
    // A test and a request are not described: nothing on them, nothing asked.
    assert.equal(prompts.some((p) => /\d+\. (test|request) /.test(p)), false);
  });

  /** A step that is refused, as a workflow of its own runs it: why. */
  const refused = async (name: string, step: string, config: Record<string, unknown>) => {
    await strut.workspace.publishWorkflowByContent(`test/${name}`, `steps:\n  - id: s\n    type: ${step}\n    config: ${JSON.stringify(config)}\n`);
    const r = await strut.run(`test/${name}`, {}, { actor: "root", principal: "root" });
    const out = r.output?.s ?? r.output;
    if (r.status === "success" && typeof out !== "string") assert.fail(`not refused: ${JSON.stringify(out)}`);
    return typeof out === "string" ? out : JSON.stringify(r.error);
  };
  const indexesOf = async () => (await once("indexes", "stadeum/code-graph/indexes", {})) as { repositories: Array<Record<string, any>>; problem?: string };
  /** `describe` as its schedule runs it: no input. */
  const scheduled = async () => {
    const r = await strut.run("stadeum/code-graph/describe", {}, { actor: "root", principal: "root" });
    assert.equal(r.status, "success", JSON.stringify(r.error));
    return r.output as { files?: number; left?: number; calls: number; failed: number; described: number; cost: number };
  };

  it("says each repository's index: on, not described as it changes, what it holds, and what describing it costs", async () => {
    const { repositories, problem } = await indexesOf();
    assert.equal(problem, undefined, "stakgraph is here");
    assert.equal(repositories.length, 1);
    const [r] = repositories;
    const idx = await index();
    assert.equal(r!["url"], REPO);
    assert.equal(r!["index"], true);
    assert.equal(r!["describe"], false, "off until a person turns it on");
    assert.equal(r!["commit"], idx?.["commit"]);
    assert.equal(r!["nodes"], Number(idx?.["node_count"]));
    assert.equal(r!["described"], idx?.["commit"], "the person's own run described it at this commit");
    const bytes = [MATH_2, CALC, APP_2, NAMES].reduce((sum, t) => sum + Buffer.byteLength(t), 0);
    assert.equal(r!["bytes"], bytes, "the indexed files, from git: node_modules is left out");
    assert.equal(r!["files"], 4, "its CodeFile nodes, counted");
    assert.equal(r!["estimate"], 0.08, "4 files at $0.02");
  });

  it("describes on its schedule only a repository a person turned descriptions on for, until it is described at its index's commit", async () => {
    prompts.length = 0;
    const third = await commit({ "src/extra.ts": "export function extra(): number {\n  return 1;\n}\n" }, "third");
    await setHead(third);
    assert.equal((await check())[0]?.indexed, true);
    // Off: the schedule's run asks nothing.
    assert.deepEqual(await scheduled(), { files: 0, left: 0, calls: 0, failed: 0, described: 0, cost: 0 });
    assert.equal(prompts.length, 0);

    const on = await once("on", "stadeum/code-graph/settings", { repository: REPO, describe: true });
    assert.deepEqual({ index: on.index, describe: on.describe }, { index: true, describe: true });
    const out = await scheduled();
    assert.deepEqual({ files: out.files, left: out.left, calls: out.calls, described: out.described }, { files: 1, left: 0, calls: 1, described: 2 }, JSON.stringify(out));
    assert.deepEqual(askedIn(promptOf("src/extra.ts")), ["0. the file as a whole", "1. function `extra` (lines 1 to 3)"]);
    assert.equal((await index())?.["described"], third, "described at the commit its index is of");
    assert.equal((await index())?.["describing"] ?? undefined, undefined, "the run said how it ended");
    // Described: the next run passes it by.
    assert.deepEqual(await scheduled(), { files: 0, left: 0, calls: 0, failed: 0, described: 0, cost: 0 });
    assert.equal(prompts.length, 1);
  });

  it("does not take again at the same commit a repository whose run died before it ended", async () => {
    const fourth = await commit({ "src/extra.ts": "export function extra(): number {\n  return 2;\n}\n" }, "fourth");
    await setHead(fourth);
    assert.equal((await check())[0]?.indexed, true);
    // A run that handed out its prompts and died: what it left is all there is.
    const idx = (await find("CodeIndex", { repo: REPO }))[0]!;
    await once("died", "graph/edit-node", { ref_id: idx.ref_id, node_data: { describing: fourth } });
    prompts.length = 0;
    assert.deepEqual(await scheduled(), { files: 0, left: 0, calls: 0, failed: 0, described: 0, cost: 0 });
    assert.equal(prompts.length, 0, "nothing asked, nothing spent");
    // A person's own run still describes it, and says how it ended.
    const out = await describeRepo();
    assert.equal(out.files, 1);
    assert.equal((await index())?.["described"], fourth);
    assert.equal((await index())?.["describing"] ?? undefined, undefined);
  });

  it("does not parse a repository with more files than a pass may parse, and keeps the index it had", async () => {
    const before = await index();
    const nodes = (await everything()).length;
    const result = await once("too-large", "stadeum/code-graph/ingest", { url: REPO, again: true, max_repo_size: 100 });
    assert.equal(result.indexed, false);
    assert.match(result.problem ?? "", /^too large to index: \d+ KB of files, over the 1 KB limit$/);
    const after = await index();
    assert.equal(after?.["failed"], before?.["commit"], "failed at the head");
    assert.equal(after?.["commit"], before?.["commit"], "the index it had stays");
    assert.equal((await everything()).length, nodes);
    assert.deepEqual(await pending(), { ingest: [], forget: [] }, "not tried again at the same head");
  });

  it("takes a repository's index out when a person turns it off, keeps its CodeIndex, and builds it again when they turn it on", async () => {
    assert.match(await refused("nowhere", "stadeum/code-graph/settings", { repository: "https://example.test/acme/nowhere", index: false }), /not one of the box's repositories/);
    const off = await once("off", "stadeum/code-graph/settings", { repository: REPO, index: false });
    assert.deepEqual({ index: off.index, describe: off.describe }, { index: false, describe: false }, "its descriptions go off with it");
    assert.match(await refused("describe-off", "stadeum/code-graph/settings", { repository: REPO, describe: true }), /turn its index on/);
    assert.deepEqual(await pending(), { ingest: [], forget: [REPO] });
    assert.deepEqual(await check(), [], "nothing to ingest");
    assert.deepEqual(await everything(), [], "its index is out of the graph");
    const kept = await index();
    assert.ok(kept, "its CodeIndex stays");
    for (const k of ["indexing", "commit", "node_count", "described", "bytes", "failed", "problem"]) assert.equal(kept?.[k] ?? undefined, undefined, k);
    assert.deepEqual(await pending(), { ingest: [], forget: [] });
    const again = await once("again-off", "stadeum/code-graph/ingest", { url: REPO, again: true });
    assert.deepEqual({ indexed: again.indexed, why: again.why }, { indexed: false, why: "its index is not turned on" });
    assert.equal((await indexesOf()).repositories[0]?.["index"], false);

    const on = await once("on-again", "stadeum/code-graph/settings", { repository: REPO, index: true });
    assert.deepEqual({ index: on.index, describe: on.describe }, { index: true, describe: false });
    assert.deepEqual(await pending(), { ingest: [REPO], forget: [] });
    const [result] = await check();
    assert.equal(result.indexed, true, JSON.stringify(result));
    assert.equal(result.changes.created, result.nodes, "from nothing");
    assert.equal((await index())?.["indexing"], true);
  });

  it("records a pass that failed, and waits for the head to move before trying again", async () => {
    const gone = pathToFileURL(join(root, "acme", "missing")).href;
    await once("repo", "graph/create-node", { node_type: "Repository", node_data: { url: gone, name: "missing", head: "0".repeat(40) } });
    assert.deepEqual(await pending(), { ingest: [], forget: [] });
    await once("gone-on", "stadeum/code-graph/settings", { repository: gone, index: true });
    assert.deepEqual(await pending(), { ingest: [gone], forget: [] });
    const [result] = await check();
    assert.equal(result.indexed, false);
    assert.ok(result.problem, JSON.stringify(result));
    const idx = await index(gone);
    assert.equal(idx?.["failed"], "0".repeat(40));
    assert.ok(idx?.["problem"]);
    assert.deepEqual(await pending(), { ingest: [], forget: [] }, "not tried again at the same head");
  });

  /** `document` as its schedule runs it: no input. */
  const documentRun = async () => {
    const r = await strut.run("stadeum/code-graph/document", {}, { actor: "root", principal: "root" });
    assert.equal(r.status, "success", JSON.stringify(r.error));
    return r.output as { written: string[]; unchanged: string[]; edited: string[]; skipped: Array<{ url: string; why: string }>; failed: Array<{ url: string; why: string }>; cost: number };
  };
  /** The repository's Concept, as the graph holds it. */
  const NAME = "acme/app";
  const conceptOf = async () => (await find("Concept", { name: NAME }))[0];
  /** The Concepts it is under, by name. */
  const parentsOf = async () => {
    const page = (await conceptOf()) ?? assert.fail("no Concept");
    const near = (await once("parents", "graph/graph-neighbors", { ref_id: page.ref_id, edge_type: ["PARENT_OF"] })) as Array<{ name: string; direction: string }>;
    return near.filter((n) => n.direction === "reverse").map((n) => n.name).sort();
  };
  /** One of stadeum/code's workspaces, and its Concept as stadeum/pods writes it at a bake. */
  const workspace = async (name: string): Promise<string> => {
    const made = await once("workspace", "graph/create-node", { node_type: "Workspace", node_data: { name } });
    await once("workspace-concept", "graph/create-node", { node_type: "Concept", node_data: { name: `${name} workspace`, description: `The workspace ${name}` } });
    return made.ref_id;
  };
  /** Put the repository in a workspace, or take it out. */
  const include = async (space: string, yes = true) => {
    const [repo] = await find("Repository", { url: REPO });
    if (yes) await once("include", "graph/create-triplet", { source_ref_id: space, target_ref_id: repo!.ref_id, edge_type: "INCLUDES", create_schema_if_missing: true });
    else await once("exclude", "graph/delete-edge", { source_ref_id: space, target_ref_id: repo!.ref_id, edge_type: "INCLUDES" });
  };
  let app = "";
  let tools = "";

  it("documents a repository a person turned Document on for: a Concept, `owner/repo`, written from its README, AGENTS.md and manifests, under Codebase and its workspaces' Concepts", async () => {
    // stadeum/code's workspaces and root, as far as this package reads them.
    await once("workspace-schema", "graph/create-schema", { type: "Workspace", attributes: { name: "string" }, key_spec: "name", title_key: "name" });
    await once("root", "graph/create-node", { node_type: "Concept", node_data: { name: "Codebase", description: "The code this box works on." } });
    app = await workspace("app");
    tools = await workspace("tools");
    await include(app);
    const head = await commit({ "README.md": "# app\n\nAdds numbers.\n", "AGENTS.md": "Run `npm test`.\n", "package.json": '{ "name": "app" }\n' }, "docs");
    await setHead(head);
    conceptPrompts.length = 0;
    // Off: nothing asked, nothing written.
    assert.deepEqual((await documentRun()).written, []);
    assert.equal(conceptPrompts.length, 0);
    assert.equal(await conceptOf(), undefined);

    const on = await once("document-on", "stadeum/code-graph/settings", { repository: REPO, document: true });
    assert.deepEqual({ document: on.document, index: on.index }, { document: true, index: true }, "beside its index, which stays as it was");
    const out = await documentRun();
    assert.deepEqual(out.written, [NAME], JSON.stringify(out));
    assert.equal(conceptPrompts.length, 1);
    const prompt = conceptPrompts[0]!;
    assert.match(prompt, /^You are writing the Concept of one repository/m, "the Repository Concepts Concept's words first");
    assert.match(prompt, /^Repository: acme\/app \(file:/m);
    assert.match(prompt, /^Workspaces that include it: app$/m);
    assert.match(prompt, /^How it ships: not said$/m);
    assert.match(prompt, /<listing>[\s\S]*^src\/$[\s\S]*<\/listing>/m, "its top level, a folder with a /");
    assert.match(prompt, /<file path="README\.md">\n# app\n\nAdds numbers\.\n<\/file>/);
    assert.deepEqual([...prompt.matchAll(/^<file path="([^"]+)">$/gm)].map((m) => m[1]), ["README.md", "AGENTS.md", "package.json"], "what it says of itself first, then its manifests");
    const page = await conceptOf();
    assert.equal(page?.properties["description"], "About acme/app");
    assert.equal(page?.properties["docs"], "Written from README.md, AGENTS.md, package.json.\n\nWorkspaces: app.\n\nCall 1.");
    assert.deepEqual(await parentsOf(), ["Codebase", "app workspace"]);
    assert.equal((await index())?.["documented"], head);
    const r = (await indexesOf()).repositories.find((x) => x["url"] === REPO);
    assert.deepEqual({ document: r?.["document"], documented: r?.["documented"], concept: r?.["concept"], edited: r?.["edited"] }, { document: true, documented: head, concept: NAME, edited: undefined });
  });

  it("writes it again, in place, only when its sources or its workspaces change, and keeps it where it belongs", async () => {
    const before = (await conceptOf())!;
    const asked = conceptPrompts.length;
    assert.deepEqual(await documentRun(), { written: [], unchanged: [REPO], edited: [], skipped: [], failed: [], cost: 0 });
    // A commit that changes none of its sources: read at the new head, and nothing asked.
    const code = await commit({ "src/extra.ts": "export function extra(): number {\n  return 3;\n}\n" }, "code");
    await setHead(code);
    assert.deepEqual((await documentRun()).unchanged, [REPO]);
    assert.equal(conceptPrompts.length, asked);
    assert.equal((await index())?.["documented"], code);
    // Its README: written again, the same Concept, so its history stays.
    const readme = await commit({ "README.md": "# app\n\nAdds and doubles numbers.\n" }, "readme");
    await setHead(readme);
    assert.deepEqual((await documentRun()).written, [NAME]);
    assert.equal(conceptPrompts.length, asked + 1);
    assert.match(conceptPrompts.at(-1)!, /Adds and doubles numbers\./);
    const after = (await conceptOf())!;
    assert.equal(after.ref_id, before.ref_id);
    assert.match(String(after.properties["docs"]), /Call 2\.$/);
    // Another workspace includes it: written again, and under that workspace's Concept too.
    await include(tools);
    assert.deepEqual((await documentRun()).written, [NAME]);
    assert.match(conceptPrompts.at(-1)!, /^Workspaces that include it: app, tools$/m);
    assert.deepEqual(await parentsOf(), ["Codebase", "app workspace", "tools workspace"]);
    // Taken out of one: written again, and out from under its Concept.
    await include(app, false);
    assert.deepEqual((await documentRun()).written, [NAME]);
    assert.deepEqual(await parentsOf(), ["Codebase", "tools workspace"]);
    // A link it lost is put back, with no call.
    const root = (await find("Concept", { name: "Codebase" }))[0]!;
    await once("unlink", "graph/delete-edge", { source_ref_id: root.ref_id, target_ref_id: after.ref_id, edge_type: "PARENT_OF" });
    assert.deepEqual((await documentRun()).unchanged, [REPO]);
    assert.deepEqual(await parentsOf(), ["Codebase", "tools workspace"]);
    assert.equal(conceptPrompts.length, asked + 3);
  });

  it("leaves a Concept someone edited alone, and says so", async () => {
    const page = (await conceptOf())!;
    await once("hand-edit", "graph/edit-node", { ref_id: page.ref_id, edits: [{ old: "Written from", new: "Hand-written from" }] });
    const asked = conceptPrompts.length;
    const agents = await commit({ "AGENTS.md": "Run `npm test`, then `npm run lint`.\n" }, "agents");
    await setHead(agents);
    const out = await documentRun();
    assert.deepEqual({ written: out.written, edited: out.edited }, { written: [], edited: [REPO] });
    assert.equal(conceptPrompts.length, asked, "nothing asked");
    assert.match(String((await conceptOf())!.properties["docs"]), /^Hand-written from/);
    const r = (await indexesOf()).repositories.find((x) => x["url"] === REPO);
    assert.deepEqual({ concept: r?.["concept"], edited: r?.["edited"] }, { concept: undefined, edited: true });
    // Put back as it was written: the package's again, and written from its new sources.
    await once("hand-undo", "graph/edit-node", { ref_id: page.ref_id, edits: [{ old: "Hand-written from", new: "Written from" }] });
    assert.deepEqual((await documentRun()).written, [NAME]);
    assert.equal(conceptPrompts.length, asked + 1);
  });

  it("no longer writes a repository's Concept once a person turns Document off, and leaves it as it is", async () => {
    const off = await once("document-off", "stadeum/code-graph/settings", { repository: REPO, document: false });
    assert.deepEqual({ document: off.document, index: off.index }, { document: false, index: true });
    const asked = conceptPrompts.length;
    const head = await commit({ "README.md": "# app\n\nAdds, doubles and halves numbers.\n" }, "readme again");
    await setHead(head);
    assert.deepEqual(await documentRun(), { written: [], unchanged: [], edited: [], skipped: [], failed: [], cost: 0 });
    assert.equal(conceptPrompts.length, asked);
    assert.ok(await conceptOf(), "it stays");
  });

  it("drops a repository's index, and its Concept, when the repository leaves the box", async () => {
    const [repo] = await find("Repository", { url: REPO });
    await once("leave", "graph/delete-node", { ref_id: repo!.ref_id, reason: "left its last workspace" });
    for (let i = 0; i < 400; i++) {
      if (!(await everything([...TYPES, "CodeIndex"])).length) {
        assert.deepEqual(await withDeleted("double", "CodeFunction"), [], "nothing is left hidden either");
        assert.equal(await conceptOf(), undefined, "its Concept goes with it");
        return;
      }
      await new Promise((r) => setTimeout(r, 50));
    }
    assert.fail("the repository's index is still in the graph");
  });
});

describe("features on a strut server", () => {
  const SHOP = "https://github.com/acme/shop";
  const NAME = "acme/shop";
  let root: string;
  let strut: any;
  let server: Server;
  let api = "";
  /** Every request the stand-in GitHub was sent, and the authorization each carried. */
  const requests: string[] = [];
  const auths: string[] = [];
  /** Every first list and every change the stand-in model was asked about. */
  const lists: string[] = [];
  /** How many first lists in a row the stand-in fails, and every git command strut ran. */
  let failLists = 0;
  const gitCalls: string[] = [];
  const sorts: string[] = [];
  /** What the stand-in model answers for a change, by the title it reads in the prompt. One that throws fails the call. */
  const decisions = new Map<string, () => unknown>();
  /** Every write-up the stand-in model was asked for, and what it answers for a feature, by the name it reads in the prompt. */
  const writeUps: string[] = [];
  const docsFor = new Map<string, () => unknown>();

  // GitHub, as the stand-in holds it.
  const now = Date.now();
  const ago = (days: number) => new Date(now - days * 86_400_000).toISOString().replace(/\.\d{3}Z$/, "Z");
  interface Pull {
    number: number;
    title: string;
    merged_at: string | null;
    updated_at: string;
    merge_commit_sha?: string;
    files: string[];
  }
  interface Commit {
    sha: string;
    message: string;
    date: string;
    /** The merged pull requests it belongs to. */
    pulls: number[];
    files: string[];
  }
  const pulls: Pull[] = [];
  const commits: Commit[] = [];
  const merged = (number: number, title: string, days: number, files: string[]) => {
    pulls.push({ number, title, merged_at: ago(days), updated_at: ago(days), merge_commit_sha: `merge${number}`, files });
    commits.push({ sha: `merge${number}`, message: `${title} (#${number})`, date: ago(days), pulls: [number], files });
  };
  const fileOf = (filename: string) => ({ filename, status: "modified", additions: 2, deletions: 1, patch: "@@ -1 +1,2 @@\n-old\n+new\n+more" });
  const commitOf = (c: Commit) => ({ sha: c.sha, html_url: `https://github.com/acme/shop/commit/${c.sha}`, commit: { message: c.message, author: { name: "Ada", date: c.date }, committer: { date: c.date } } });
  const github = (path: string, query: URLSearchParams): unknown => {
    const page = (items: unknown[]) => items.slice((Number(query.get("page") ?? 1) - 1) * 100, Number(query.get("page") ?? 1) * 100);
    const repo = "/repos/acme/shop";
    if (path === `${repo}/pulls`) return page([...pulls].sort((a, b) => b.updated_at.localeCompare(a.updated_at)).map((p) => ({ ...p, html_url: `https://github.com/acme/shop/pull/${p.number}` })));
    if (path === `${repo}/commits`) return page(commits.filter((c) => c.date >= (query.get("since") ?? "")).sort((a, b) => b.date.localeCompare(a.date)).map(commitOf));
    let m = /^\/repos\/acme\/shop\/commits\/([^/]+)(\/pulls)?$/.exec(path);
    if (m) {
      const c = commits.find((x) => x.sha === m![1]);
      if (!c) return undefined;
      if (m[2]) return pulls.filter((p) => c.pulls.includes(p.number) && p.merged_at);
      return { ...commitOf(c), files: c.files.map(fileOf), stats: { additions: 2, deletions: 1 } };
    }
    m = /^\/repos\/acme\/shop\/(pulls|issues)\/(\d+)(\/\w+)?$/.exec(path);
    const pr = m ? pulls.find((p) => p.number === Number(m![2])) : undefined;
    if (!m || !pr) return undefined;
    if (!m[3] && m[1] === "pulls") return { ...pr, body: `Why: ${pr.title}.`, user: { login: "ada" }, head: { ref: "work" }, base: { ref: "main" }, html_url: `https://github.com/acme/shop/pull/${pr.number}` };
    if (m[3] === "/files") return page(pr.files.map(fileOf));
    if (m[3] === "/commits") return [{ sha: `c${pr.number}000000`, commit: { author: { name: "Ada" }, message: pr.title } }];
    if (m[3] === "/reviews" || m[3] === "/comments") return [];
    return undefined;
  };

  const once = async (name: string, step: string, config: Record<string, unknown>) => {
    await strut.workspace.publishWorkflowByContent(`test/${name}`, `steps:\n  - id: s\n    type: ${step}\n    config: ${JSON.stringify(config)}\n`);
    const r = await strut.run(`test/${name}`, {}, { actor: "root", principal: "root" });
    assert.equal(r.status, "success", JSON.stringify(r.error));
    const out = r.output.s ?? r.output;
    assert.notEqual(typeof out, "string", String(out));
    return out;
  };
  const refused = async (name: string, step: string, config: Record<string, unknown>) => {
    await strut.workspace.publishWorkflowByContent(`test/${name}`, `steps:\n  - id: s\n    type: ${step}\n    config: ${JSON.stringify(config)}\n`);
    const r = await strut.run(`test/${name}`, {}, { actor: "root", principal: "root" });
    const out = r.output?.s ?? r.output;
    if (r.status === "success" && typeof out !== "string") assert.fail(`not refused: ${JSON.stringify(out)}`);
    return typeof out === "string" ? out : JSON.stringify(r.error);
  };
  const find = async (type: string, where: Record<string, unknown> = {}) =>
    (await once("find", "graph/find", { node_type: type, where, limit: 500 })).nodes as Array<{ ref_id: string; properties: Record<string, any> }>;
  const index = async () => (await find("CodeIndex", { repo: SHOP }))[0]!.properties;
  const concept = async (name: string) => (await find("Concept", { name }))[0];
  /** The features under the repository's Concept, by name. */
  const features = async () => {
    const page = (await concept(NAME))!;
    const near = (await once("children", "graph/graph-neighbors", { ref_id: page.ref_id, edge_type: ["PARENT_OF"] })) as Array<{ name: string; direction: string }>;
    return near.filter((n) => n.direction === "forward").map((n) => n.name).sort();
  };
  /** The links out of a node of `type` found by `where`, each `<EDGE> <target's name or title>`, sorted. */
  const out = async (type: string, where: Record<string, unknown>, among: string[]) => {
    const [source] = await find(type, where);
    // One after another: `once` publishes a workflow of one name.
    const targets: Array<{ ref_id: string; properties: Record<string, any> }> = [];
    for (const t of among) targets.push(...(await find(t, t === "Concept" ? { name: { contains: `(${NAME})` } } : { repo: SHOP })));
    const label = new Map(targets.map((n) => [n.ref_id, String(n.properties["name"] ?? n.properties["title"])]));
    const { edges } = await once("edges", "graph/graph-edges", { ref_ids: [source!.ref_id], among: targets.map((n) => n.ref_id) });
    return (edges as Array<{ source: string; target: string; edge_type: string }>).filter((e) => e.source === source!.ref_id && label.has(e.target)).map((e) => `${e.edge_type} ${label.get(e.target)}`).sort();
  };
  /** `features` as its schedule runs it, GitHub's address pointed at the stand-in. */
  const run = async (params: Record<string, Record<string, unknown>> = {}) => {
    const r = await strut.run("stadeum/code-graph/features", {}, {
      actor: "root",
      principal: "root",
      paramOverrides: { "stadeum/code-graph/feature-sweep": { api, ...params["sweep"] }, "stadeum/code-graph/feature-change": { api } },
    });
    assert.equal(r.status, "success", JSON.stringify(r.error));
    return r.output;
  };
  const setHead = async (head: string) => {
    const [repo] = await find("Repository", { url: SHOP });
    await once("head", "graph/edit-node", { ref_id: repo!.ref_id, node_data: { head } });
  };
  const titleIn = (prompt: string) => /^# (?:Pull request #\d+|Commit \w+): (.+)$/m.exec(prompt)?.[1] ?? "";
  const featureIn = (prompt: string) => /^Feature: (.+)$/m.exec(prompt)?.[1] ?? "";
  const writeUpOf = (name: string) => writeUps.filter((p) => featureIn(p) === name).at(-1) ?? assert.fail(`no write-up asked for ${name}`);
  /** Each file a feature links to, by repository and path, with its importance. */
  const weights = async (name: string) => {
    const page = (await concept(name))!;
    const r = await once("importance", "graph/query", { cypher: "MATCH (c:Node)-[e:MODIFIES]->(f:Node) WHERE c.ref_id = $ref RETURN f.repo AS repo, f.path AS path, e.importance AS importance ORDER BY path", params: { ref: page.ref_id } });
    return r.rows.map((row: any) => [row.repo === SHOP ? row.path : `${row.repo} ${row.path}`, Number(row.importance)]);
  };

  before(async () => {
    delete process.env["STRUT_API_KEY"];
    // The person's GitHub token, as strut hands it to a step of a package that says `requires.git`: never sent to this stand-in, which is not GitHub's own API.
    process.env["GITHUB_TOKEN"] = "stand-in-token";
    server = createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      requests.push(`${url.pathname}${url.search}`);
      auths.push(String(req.headers["authorization"] ?? ""));
      const body = github(url.pathname, url.searchParams);
      res.writeHead(body === undefined ? 404 : 200, { "content-type": "application/json" });
      res.end(JSON.stringify(body ?? { message: "Not Found" }));
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    api = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    answerers.push((text) => {
      if (text.includes("List the repository's features:")) {
        lists.push(text);
        if (failLists > 0) {
          failLists--;
          throw new Error("the model is down");
        }
        return finalAnswer({
          features: [
            { name: "Shopping Cart", description: "People put things in a cart and see the total.", docs: "The cart: `src/cart.ts`.", files: ["src/cart.ts", "./src/checkout.ts", "src/gone.ts"] },
            // Someone else's Concept has this name already.
            { name: "Search (acme/shop)", description: "People find things.", docs: "Search.", files: ["src/search.ts"] },
          ],
        });
      }
      if (text.includes("this feature's write-up from its history")) {
        writeUps.push(text);
        const answer = docsFor.get(featureIn(text));
        return answer ? answer() : { docs: `About ${featureIn(text)}.` };
      }
      if (!text.includes("Sort this change into the repository's features.")) return undefined;
      sorts.push(text);
      const decide = decisions.get(titleIn(text));
      if (!decide) throw new Error(`the stand-in has no decision for "${titleIn(text)}"`);
      return decide();
    });
    root = await mkdtemp(join(tmpdir(), "strut-code-graph-features-"));
    // The repository on this machine: git reads it in place of github.com, the way strut's own git tests give git a machine of its own.
    const shop = join(root, "shop");
    await mkdir(join(shop, "src"), { recursive: true });
    for (const name of ["cart", "checkout", "gift", "search"]) await writeFile(join(shop, "src", `${name}.ts`), `export const ${name} = 1;\n`);
    git(root, "init", "--quiet", "--initial-branch=main", shop);
    git(shop, "add", "-A");
    git(shop, "commit", "--quiet", "-m", "shop");
    const { runProcess } = await from<any>("shell.ts");
    const shell = (req: { cmd: string; args?: string[] }) => {
      if (req.cmd !== "git") return runProcess(req);
      gitCalls.push((req.args ?? []).join(" "));
      return runProcess({ ...req, args: ["-c", `url.${pathToFileURL(shop).href}.insteadOf=${SHOP}`, ...(req.args ?? [])] });
    };
    strut = await startStrut(root, { shell });
    // The box's repository, its index and its Concept, as stadeum/code, `check` and Document leave them.
    await once("schema", "graph/create-schema", { type: "Repository", attributes: { url: "string", name: "string", head: "?string" }, key_spec: "url", title_key: "name" });
    await once("repo", "graph/create-node", { node_type: "Repository", node_data: { url: SHOP, name: "shop", head: "h1" } });
    await once("index-on", "stadeum/code-graph/settings", { repository: SHOP, index: true });
    const [idx] = await find("CodeIndex", { repo: SHOP });
    await once("indexed", "graph/edit-node", { ref_id: idx!.ref_id, node_data: { commit: "h1" } });
    for (const [path, description] of [
      ["src/cart.ts", "Holds the cart's items and its total."],
      ["src/checkout.ts", "Takes the payment for a cart."],
      ["src/gift.ts", "Redeems gift cards."],
      ["src/search.ts", "Ranks the things for a query."],
    ]) {
      await once("file", "graph/create-node", { node_type: "CodeFile", node_data: { code_id: codeId(SHOP, `File:${path}`), repo: SHOP, path, name: path.split("/").pop(), hash: "h", description } });
    }
    // Another repository's file of the same path: never linked to this one's features.
    await once("other", "graph/create-node", { node_type: "CodeFile", node_data: { code_id: codeId("https://github.com/acme/other", "File:src/cart.ts"), repo: "https://github.com/acme/other", path: "src/cart.ts", name: "cart.ts", hash: "h" } });
    await once("page", "graph/create-node", { node_type: "Concept", node_data: { name: NAME, description: "A small shop on the web", docs: "Sells things to people." } });
    await once("theirs", "graph/create-node", { node_type: "Concept", node_data: { name: "Search (acme/shop)", description: "Someone's own notes on search" } });
    // Two merged in the last ten days, and one of them at the same second as upkeep; one merged long ago; one never merged; one commit straight to main.
    merged(5, "Old checkout", 20, ["src/checkout.ts"]);
    // Inside the workflow's 10 days, outside the 7 a person chooses below: never read.
    merged(12, "Before the lookback", 8, ["src/cart.ts"]);
    merged(1, "Add a cart", 3, ["src/cart.ts", "src/missing.ts"]);
    merged(2, "Gift cards", 2, ["src/gift.ts", "src/cart.ts"]);
    merged(3, "chore: bump deps", 2, ["package.json"]);
    pulls.push({ number: 4, title: "Abandoned", merged_at: null, updated_at: ago(1), files: ["src/x.ts"] });
    commits.push({ sha: "d1", message: "Fix the search ranking\n\nTitles first.", date: ago(1), pulls: [], files: ["src/search.ts"] });
    decisions.set("Add a cart", () => ({ actions: ["add"], existing: ["shopping-cart"], create: [], update: [], themes: ["cart"], summary: "Adds a cart.", reasoning: "The cart." }));
    decisions.set("Gift cards", () => ({
      actions: ["create", "add"],
      existing: ["shopping-cart"],
      create: [{ name: "Gift Cards", description: "People pay with gift cards." }],
      update: [{ id: "shopping-cart", description: "People put things in a cart, pay with gift cards and see the total." }],
      themes: ["payments", "cart"],
      summary: "Adds gift cards.",
      reasoning: "A new way to pay.",
      declarations: [{ file: "src/gift.ts", names: ["redeem"] }],
    }));
    decisions.set("Fix the search ranking", () => ({ actions: ["ignore"], existing: [], create: [], update: [], themes: ["ranking"], summary: "Ranks titles first.", reasoning: "No feature of its own." }));
    docsFor.set("Shopping Cart", () => ({ docs: "The cart: `src/cart.ts`. Gift cards pay for it: `src/gift.ts`." }));
    docsFor.set("Gift Cards", () => ({ docs: "Gift cards, redeemed in `src/gift.ts`." }));
  });

  after(async () => {
    await strut?.close?.();
    server?.close();
    delete process.env["GITHUB_TOKEN"];
    if (root) await rm(root, { recursive: true, force: true });
  });

  it("installs the switch's workflows and their schedule, and reads pull requests without sending strut's token for GitHub to another address", async () => {
    const { packages } = await (await strut.app.request("/packages")).json();
    const pkg = packages.find((p: any) => p.package === "stadeum/code-graph");
    assert.equal(pkg?.version, "0.8.0");
    const { automations } = await (await strut.app.request("/automations")).json();
    assert.ok(automations.some((a: any) => a.package === "stadeum/code-graph" && a.workflow === "stadeum/code-graph/features"), JSON.stringify(automations.map((a: any) => a.workflow)));
    for (const name of ["features", "feature-sweep", "feature-change"]) assert.ok(await strut.workspace.getWorkflowMetadata(`stadeum/code-graph/${name}`), name);
  });

  it("does nothing while Features is off: no model, and no GitHub", async () => {
    const r = await once("status", "stadeum/code-graph/indexes", {});
    const s = r.repositories.find((x: any) => x.url === SHOP);
    assert.equal(s.features, false, "off until a person turns it on");
    await run();
    assert.deepEqual({ requests: requests.length, lists: lists.length, sorts: sorts.length }, { requests: 0, lists: 0, sorts: 0 });
  });

  it("turns Features on only with the index, and Document with it", async () => {
    await once("off", "stadeum/code-graph/settings", { repository: SHOP, index: false });
    assert.match(await refused("refused", "stadeum/code-graph/settings", { repository: SHOP, features: true }), /turn its index on to map its features/);
    await once("on", "stadeum/code-graph/settings", { repository: SHOP, index: true });
    const on = await once("features-on", "stadeum/code-graph/settings", { repository: SHOP, features: true, lookback_days: 7, feature_detail: "more" });
    assert.deepEqual(
      { index: on.index, document: on.document, features: on.features, lookback_days: on.lookback_days, feature_detail: on.feature_detail },
      { index: true, document: true, features: true, lookback_days: 7, feature_detail: "more" },
    );
    // Changed, and put back to its default.
    assert.equal((await once("fewer", "stadeum/code-graph/settings", { repository: SHOP, feature_detail: "fewer" })).feature_detail, "fewer");
    const back = await once("by-size", "stadeum/code-graph/settings", { repository: SHOP, feature_detail: null });
    assert.deepEqual({ detail: back.feature_detail, lookback: back.lookback_days, features: back.features }, { detail: undefined, lookback: 7, features: true });
    assert.match(await refused("bad-detail", "stadeum/code-graph/settings", { repository: SHOP, feature_detail: "lots" }), /fewer|more|invalid/i);
    await once("fewer-again", "stadeum/code-graph/settings", { repository: SHOP, feature_detail: "fewer" });
    const r = (await once("status", "stadeum/code-graph/indexes", {})).repositories.find((x: any) => x.url === SHOP);
    assert.deepEqual({ lookback_days: r.lookback_days, feature_detail: r.feature_detail }, { lookback_days: 7, feature_detail: "fewer" });
  });

  it("tries a first list's agent once more when it fails, then waits: the run goes on, and nothing is listed", async () => {
    failLists = 100;
    const asked = lists.length;
    await run();
    assert.ok(lists.length - asked >= 2, `tried again: ${lists.length - asked} calls`);
    assert.deepEqual(await features(), []);
    const idx = await index();
    assert.deepEqual({ swept: idx["swept"] ?? undefined, head: idx["swept_head"] }, { swept: undefined, head: "h1" }, "waits for its head to move");
    const seen = lists.length;
    await run();
    assert.equal(lists.length, seen, "not asked again at the same head");
    // Turned off and on again, it is due at once.
    await once("off-again", "stadeum/code-graph/settings", { repository: SHOP, features: false });
    await once("on-again", "stadeum/code-graph/settings", { repository: SHOP, features: true });
    failLists = 0;
  });

  it("lists the features once, under the repository's Concept, linked to the files the list named, then sorts each change since, oldest first", async () => {
    const asked = lists.length;
    const checkouts = gitCalls.length;
    await run();
    assert.equal(lists.length - asked, 1, "one first list");
    const list = lists.at(-1)!;
    assert.match(list, /You are a software architect analyzing a codebase to identify its core\nfeatures\. Your working directory is a checkout of the repository\./, "the Finding Features Concept's words, as the agent's system");
    assert.match(list, /read its key\nfiles: the README, entry points, route definitions, the main modules\./, "how to explore the checkout");
    assert.match(list, /^It is a small repository: 4 files in its code index\. Aim for 1 to 3 features \(fewer than its size alone would give, as a person chose\)\.$/m);
    assert.ok(gitCalls.slice(checkouts).some((c) => / worktree add .*\/shop /.test(c)), "the agent's working directory, a checkout of the repository");
    assert.ok(gitCalls.some((c) => c.includes(SHOP)), "read from its address, which git here reads from the copy on this machine");
    assert.match(list, /<concept>\nA small shop on the web\n\nSells things to people\.\n<\/concept>/);
    assert.match(list, /^src\/cart\.ts — Holds the cart's items and its total\.$/m);

    assert.deepEqual(await features(), ["Gift Cards (acme/shop)", "Shopping Cart (acme/shop)"], "Search is someone else's Concept: not taken over");
    assert.equal((await concept("Search (acme/shop)"))!.properties["description"], "Someone's own notes on search");
    const cart = (await concept("Shopping Cart (acme/shop)"))!;
    assert.equal(cart.properties["docs"], "The cart: `src/cart.ts`. Gift cards pay for it: `src/gift.ts`.", "written up again from its history");
    assert.equal(cart.properties["description"], "People put things in a cart, pay with gift cards and see the total.", "changed by the change that needed it");
    assert.equal(cart.properties["unique_source_id"] ?? undefined, undefined, "no stamp strut would read as a page from git");
    assert.deepEqual(await out("Concept", { name: "Shopping Cart (acme/shop)" }, ["CodeFile"]), ["MODIFIES cart.ts", "MODIFIES checkout.ts", "MODIFIES gift.ts"], "the files its list named and its changes touched; a path not in the index is passed by");
    assert.deepEqual(await weights("Shopping Cart (acme/shop)"), [["src/cart.ts", 1], ["src/checkout.ts", 1], ["src/gift.ts", 0.75]], "its list's files are 1; gift.ts, in one of its two changes and named in its write-up, 0.5 + 0.5 × 0.5; by this repository's paths only");
    assert.deepEqual(await weights("Gift Cards (acme/shop)"), [["src/cart.ts", 0.49], ["src/gift.ts", 1]], "both in its one change; only gift.ts named in its write-up");

    // A write-up for each feature a change touched, from its history; the first list's from its own words, a new one from nothing.
    assert.deepEqual(writeUps.map(featureIn).sort(), ["Gift Cards", "Shopping Cart"], "one call each, and none for a feature no change touched");
    const cartUp = writeUpOf("Shopping Cart");
    assert.match(cartUp, /You are writing SUCCINCT documentation for one feature/, "the Feature Docs Concept's words");
    assert.match(cartUp, /^Repository: acme\/shop\nFeature: Shopping Cart\nDescription: People put things in a cart, pay with gift cards and see the total\.\nChanges in its history: 2 \(2 pull requests, 0 commits\)$/m);
    assert.match(cartUp, /## Its write-up now\n\nThe cart: `src\/cart\.ts`\.\n/);
    assert.match(cartUp, /### Pull request #1: Add a cart\n\*\*Merged\*\*: \S+\n\*\*Summary\*\*: Adds a cart\.\n\*\*Files changed\*\*: src\/cart\.ts, src\/missing\.ts\n\n### Pull request #2: Gift cards\n[\s\S]*\*\*New declarations\*\*: src\/gift\.ts: redeem/);
    assert.match(cartUp, /Update this feature's write-up from its history, or answer `unchanged: true` when it still holds\.$/);
    assert.match(writeUpOf("Gift Cards"), /Write this feature's write-up from its history\.$/);
    assert.equal((await concept("Gift Cards (acme/shop)"))!.properties["docs"], "Gift cards, redeemed in `src/gift.ts`.");

    // Oldest first, one call each; upkeep with none; the one at the same second after it, by number.
    assert.deepEqual(sorts.map(titleIn), ["Add a cart", "Gift cards", "Fix the search ranking"]);
    assert.match(sorts[0]!, /You are a software historian reading a codebase's history in order\./);
    const last = (await readFile(join(HERE, "concepts", "Sorting Changes.md"), "utf8")).trim().split("\n").at(-1)!;
    assert.ok(sorts[0]!.includes(last), "the Sorting Changes Concept arrives whole");
    assert.match(sorts[0]!, /- \*\*Shopping Cart\*\* \(`shopping-cart`\): People put things in a cart and see the total\. \[0 changes\]/);
    assert.match(sorts[0]!, /```diff\n@@ -1 \+1,2 @@\n-old\n\+new\n\+more\n```/, "the change's patches");
    assert.match(sorts[1]!, /\(`shopping-cart`\): People put things in a cart and see the total\. \[1 change\]/, "the features as the change before left them");
    assert.match(sorts[1]!, /newest first\)\n\ncart\n/);
    assert.match(sorts[2]!, /^# Commit d1: Fix the search ranking$/m);

    const changes = await find("CodeChange", { repo: SHOP });
    assert.deepEqual(changes.map((c) => `${c.properties["kind"]} ${c.properties["number"] ?? c.properties["sha"]} ${c.properties["title"]}`).sort(), [
      "commit d1 Fix the search ranking",
      "pull_request 1 Add a cart",
      "pull_request 2 Gift cards",
      "pull_request 3 chore: bump deps",
    ]);
    const chore = changes.find((c) => Number(c.properties["number"]) === 3)!;
    assert.equal(chore.properties["skipped"], "^chore:");
    const gift = changes.find((c) => Number(c.properties["number"]) === 2)!;
    assert.equal(gift.properties["summary"], "Adds gift cards.");
    assert.deepEqual(gift.properties["files"], ["src/gift.ts", "src/cart.ts"]);
    assert.deepEqual(gift.properties["declarations"], ["src/gift.ts: redeem"]);
    assert.deepEqual(await out("CodeChange", { repo: SHOP, number: 2 }, ["Concept", "CodeFile"]), ["MODIFIES cart.ts", "MODIFIES gift.ts", "TOUCHES Gift Cards (acme/shop)", "TOUCHES Shopping Cart (acme/shop)"]);
    assert.deepEqual(await out("CodeChange", { repo: SHOP, number: 1 }, ["Concept", "CodeFile"]), ["MODIFIES cart.ts", "TOUCHES Shopping Cart (acme/shop)"], "a file not in the index is passed by");
    assert.deepEqual(await out("CodeChange", { repo: SHOP, sha: "d1" }, ["Concept", "CodeFile"]), ["MODIFIES search.ts"]);

    const idx = await index();
    const hashes = stamps(idx["feature_text"]);
    for (const name of ["Shopping Cart (acme/shop)", "Gift Cards (acme/shop)"]) assert.equal(hashes.get(name), textOf((await concept(name))!), `${name}'s write-up is the sweep's: its hash kept`);
    assert.deepEqual(idx["feature_files"], ["Shopping Cart (acme/shop)@src/cart.ts", "Shopping Cart (acme/shop)@src/checkout.ts"], "its first list's files the index holds, kept for when it is rebuilt");
    assert.equal(idx["swept"], new Date(ago(1)).toISOString(), "read up to the newest change");
    assert.equal(idx["swept_head"], "h1");
    assert.equal(idx["changes_left"] ?? undefined, undefined);
    assert.deepEqual(idx["themes"], ["payments", "cart", "ranking"]);
    const r = (await once("status", "stadeum/code-graph/indexes", {})).repositories.find((x: any) => x.url === SHOP);
    assert.deepEqual({ features: r.features, feature_count: r.feature_count, swept: r.swept, changes_left: r.changes_left }, { features: true, feature_count: 2, swept: idx["swept"], changes_left: undefined });
    assert.ok(auths.length && auths.every((a) => a === ""), `the run's token for github.com goes to GitHub's own API only, not this stand-in: ${[...new Set(auths)].join(", ")}`);
    assert.ok(!requests.some((r) => r.includes("/pulls?") && r.includes("page=2")), "one page of pull requests");
    assert.ok(!requests.some((r) => r.startsWith("/repos/acme/shop/pulls/3")), "upkeep is not read");
  });

  it("calls no model and no GitHub when nothing new has merged", async () => {
    const seen = { requests: requests.length, lists: lists.length, sorts: sorts.length };
    await run();
    assert.deepEqual({ requests: requests.length, lists: lists.length, sorts: sorts.length }, seen);
  });

  it("writes nothing when the model says a feature's write-up still holds", async () => {
    merged(10, "Cart badge", 0, ["src/cart.ts"]);
    decisions.set("Cart badge", () => ({ actions: ["add"], existing: ["shopping-cart"], create: [], update: [], themes: [], summary: "Shows a badge.", reasoning: "r" }));
    docsFor.set("Shopping Cart", () => ({ unchanged: true }));
    const was = (await concept("Shopping Cart (acme/shop)"))!;
    const kept = (await index())["feature_text"];
    const asked = writeUps.length;
    await setHead("h1b");
    await run();
    assert.equal(writeUps.length, asked + 1, "one write-up asked for");
    assert.match(writeUpOf("Shopping Cart"), /Changes in its history: 3 [\s\S]*### Pull request #10: Cart badge/);
    const now = (await concept("Shopping Cart (acme/shop)"))!;
    assert.deepEqual({ docs: now.properties["docs"], description: now.properties["description"] }, { docs: was.properties["docs"], description: was.properties["description"] });
    assert.deepEqual((await index())["feature_text"], kept);
    docsFor.set("Shopping Cart", () => ({ docs: "The cart: `src/cart.ts`. Gift cards pay for it: `src/gift.ts`." }));
  });

  it("sorts a new pull request with one call, and leaves a feature someone edited as they wrote it", async () => {
    const gift = (await concept("Gift Cards (acme/shop)"))!;
    await once("hand-edit", "graph/edit-node", { ref_id: gift.ref_id, node_data: { description: "Gift cards, as our team says it" } });
    merged(6, "Gift card balance", 0, ["src/gift.ts"]);
    decisions.set("Gift card balance", () => ({ actions: ["add"], existing: ["gift-cards"], create: [], update: [{ id: "gift-cards", description: "People pay with gift cards and see their balance." }], themes: [], summary: "Shows a balance.", reasoning: "r" }));
    await setHead("h2");
    const seen = { lists: lists.length, sorts: sorts.length, writeUps: writeUps.length };
    await run();
    assert.deepEqual({ lists: lists.length - seen.lists, sorts: sorts.length - seen.sorts }, { lists: 0, sorts: 1 }, "one sorting call, and no first list again");
    assert.equal((await concept("Gift Cards (acme/shop)"))!.properties["description"], "Gift cards, as our team says it");
    assert.deepEqual(await out("CodeChange", { repo: SHOP, number: 6 }, ["Concept"]), ["TOUCHES Gift Cards (acme/shop)"], "its history still grows");
    assert.equal(writeUps.length - seen.writeUps, 0, "no write-up asked for a feature someone edited");
    assert.equal((await concept("Gift Cards (acme/shop)"))!.properties["docs"], "Gift cards, redeemed in `src/gift.ts`.");
    // Edited while its write-up was being written: left as they wrote it, and said so.
    const late = await once("late", "stadeum/code-graph/summaries", { url: SHOP, asked: [{ name: "Gift Cards (acme/shop)" }], answers: [{ docs: "Not theirs." }] });
    assert.deepEqual({ written: late.written, edited: late.edited }, { written: [], edited: ["Gift Cards (acme/shop)"] });
    assert.equal((await concept("Gift Cards (acme/shop)"))!.properties["docs"], "Gift cards, redeemed in `src/gift.ts`.");
    assert.equal((await index())["swept_head"], "h2");
  });

  it("stops at a change whose call failed, and reads it again first at the next run; leaves out a write-up whose call failed", async () => {
    merged(7, "Breaks the model", 0, ["src/cart.ts"]);
    merged(8, "After the break", 0, ["src/cart.ts"]);
    pulls.find((p) => p.number === 8)!.merged_at = pulls.find((p) => p.number === 8)!.updated_at = new Date(Date.parse(pulls.find((p) => p.number === 7)!.merged_at!) + 1000).toISOString().replace(/\.\d{3}Z$/, "Z");
    decisions.set("Breaks the model", () => {
      throw new Error("the model is down");
    });
    decisions.set("After the break", () => ({ actions: ["add"], existing: ["shopping-cart"], create: [], update: [], themes: [], summary: "More cart.", reasoning: "r" }));
    await setHead("h3");
    const seen = sorts.length;
    await run();
    assert.deepEqual(sorts.slice(seen).map(titleIn), ["Breaks the model", "Breaks the model"], "tried twice, and the change after it not asked about");
    assert.equal((await find("CodeChange", { repo: SHOP, number: 7 })).length, 0);
    let idx = await index();
    assert.equal(Number(idx["changes_left"]), 2);
    assert.equal(idx["swept_head"], "h2", "not swept at this head");
    // The model is back: the next run, at the same head, reads both, one a run.
    decisions.set("Breaks the model", () => ({ actions: ["ignore"], existing: [], create: [], update: [], themes: [], summary: "Nothing for people.", reasoning: "r" }));
    await run({ sweep: { max_changes: 1 } });
    idx = await index();
    assert.deepEqual({ left: Number(idx["changes_left"]), head: idx["swept_head"] }, { left: 1, head: "h2" });
    assert.equal(titleIn(sorts.at(-1)!), "Breaks the model");
    // A write-up's call that fails is tried once more, then left out: the run goes on.
    const docs = (await concept("Shopping Cart (acme/shop)"))!.properties["docs"];
    const asked = writeUps.length;
    docsFor.set("Shopping Cart", () => {
      throw new Error("the model is down");
    });
    await run();
    assert.equal(writeUps.length - asked, 2, "tried twice");
    assert.equal((await concept("Shopping Cart (acme/shop)"))!.properties["docs"], docs, "its write-up stays as it was");
    docsFor.set("Shopping Cart", () => ({ docs: "The cart: `src/cart.ts`. Gift cards pay for it: `src/gift.ts`." }));
    idx = await index();
    assert.deepEqual({ left: idx["changes_left"] ?? undefined, head: idx["swept_head"] }, { left: undefined, head: "h3" });
    assert.equal(titleIn(sorts.at(-1)!), "After the break");
    assert.equal((await find("CodeChange", { repo: SHOP })).length, 8);
  });

  it("puts every link back after the index is rebuilt from nothing: by repository and path, weighed as before", async () => {
    const before = { cart: await weights("Shopping Cart (acme/shop)"), gift: await weights("Gift Cards (acme/shop)"), change: await out("CodeChange", { repo: SHOP, number: 2 }, ["Concept", "CodeFile"]) };
    // The index taken out and written again: each file a new node, with no links.
    for (const f of await find("CodeFile", { repo: SHOP })) {
      await once("erase", "graph/delete-node", { ref_id: f.ref_id, reason: "index rebuilt" });
      const { code_id, repo, path, name, hash, description } = f.properties;
      await once("rewrite", "graph/create-node", { node_type: "CodeFile", node_data: { code_id, repo, path, name, hash, description } });
    }
    assert.deepEqual(await weights("Shopping Cart (acme/shop)"), [], "the links went with the old files");
    await setHead("h3b");
    const seen = { sorts: sorts.length, writeUps: writeUps.length };
    await run();
    assert.deepEqual({ sorts: sorts.length, writeUps: writeUps.length }, seen, "nothing new to sort or write up");
    assert.deepEqual(await weights("Shopping Cart (acme/shop)"), before.cart);
    assert.deepEqual(before.cart, [["src/cart.ts", 1], ["src/checkout.ts", 1], ["src/gift.ts", 0.625]], "gift.ts in one of its four changes, and named in its write-up");
    assert.deepEqual(await weights("Gift Cards (acme/shop)"), before.gift);
    assert.deepEqual(await out("CodeChange", { repo: SHOP, number: 2 }, ["Concept", "CodeFile"]), before.change);
  });

  it("stops when Features is turned off, and goes off with the index", async () => {
    const off = await once("features-off", "stadeum/code-graph/settings", { repository: SHOP, features: false });
    assert.deepEqual({ features: off.features, document: off.document }, { features: false, document: true });
    merged(9, "While off", 0, ["src/cart.ts"]);
    await setHead("h4");
    const seen = { requests: requests.length, sorts: sorts.length };
    await run();
    assert.deepEqual({ requests: requests.length, sorts: sorts.length }, seen, "nothing read, nothing asked");
    assert.deepEqual(await features(), ["Gift Cards (acme/shop)", "Shopping Cart (acme/shop)"], "the features stay");
    await once("features-on-again", "stadeum/code-graph/settings", { repository: SHOP, features: true });
    const idx = await once("index-off", "stadeum/code-graph/settings", { repository: SHOP, index: false });
    assert.deepEqual({ index: idx.index, features: idx.features }, { index: false, features: false });
  });

  it("keeps a repository's features, changes and where its sweep had come when only its index is turned off", async () => {
    const kept = await index();
    // As `check` hands it on once the index is off.
    const gone = await once("index-forget", "stadeum/code-graph/forget", { url: SHOP });
    assert.deepEqual({ features: gone.features, changes: gone.changes }, { features: undefined, changes: undefined });
    assert.deepEqual(await features(), ["Gift Cards (acme/shop)", "Shopping Cart (acme/shop)"]);
    assert.equal((await find("CodeChange", { repo: SHOP })).length, 8);
    const idx = await index();
    for (const k of ["feature_text", "feature_files", "swept", "swept_ids", "themes"]) assert.deepEqual(idx[k], kept[k], k);
    assert.equal(idx["commit"] ?? undefined, undefined, "its index is gone");
  });

  it("takes a repository's features and changes with it when it leaves the box, except a feature someone edited", async () => {
    assert.ok(await concept("Shopping Cart (acme/shop)"));
    const [repo] = await find("Repository", { url: SHOP });
    await once("leave", "graph/delete-node", { ref_id: repo!.ref_id, reason: "left its last workspace" });
    for (let i = 0; i < 400 && (await find("CodeIndex", { repo: SHOP })).length; i++) await new Promise((r) => setTimeout(r, 50));
    assert.equal((await find("CodeIndex", { repo: SHOP })).length, 0, "its CodeIndex is gone");
    assert.equal(await concept("Shopping Cart (acme/shop)"), undefined, "its feature goes with it");
    assert.equal((await concept("Gift Cards (acme/shop)"))!.properties["description"], "Gift cards, as our team says it", "someone's edit stays");
    assert.equal((await concept("Search (acme/shop)"))!.properties["description"], "Someone's own notes on search", "never its own");
    assert.equal((await find("CodeChange", { repo: SHOP })).length, 0, "its changes go with it");
  });
});
