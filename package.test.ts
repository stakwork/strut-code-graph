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
import { randomBytes } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { KINDS, LINKS, TYPES, codeId, filesIn, globRe, parsedSize, pending as pendingOf, plan, repeats, statusOf, wanted, wordsOf, type Ctx, type Have, type Index, type Parsed, type ParsedNode } from "./steps/_graph.ts";
import { DESCRIBED, asks, estimate, next, promptFor, windows } from "./steps/_describe.ts";
import { conceptName } from "./steps/_document.ts";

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
    assert.deepEqual(files.sort(), [...TYPES, "CodeIndex"].sort());
    assert.deepEqual([...new Set(Object.values(KINDS).map((kind) => kind.type))].sort(), [...TYPES].sort());
    const declared: string[] = [];
    for (const type of TYPES) {
      const text = await readFile(join(HERE, "graph", `${type}.yaml`), "utf8");
      for (const m of text.matchAll(/^\s+- \[([A-Z_]+), ([A-Za-z]+)\]$/gm)) declared.push(`${type} ${m[1]} ${m[2]}`);
    }
    const written = LINKS.flatMap((l) => l.targets.map((t) => `${l.source} ${l.edge} ${t}`));
    assert.deepEqual(declared.sort(), written.sort());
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
    assert.deepEqual(statusOf("https://example.test/acme/a", undefined), { url: "https://example.test/acme/a", document: false, index: false, describe: false });
    assert.deepEqual(statusOf("https://example.test/acme/a", at("https://example.test/acme/a", { commit: "a1", nodes: 3, indexing: true, describe: true })), {
      url: "https://example.test/acme/a",
      document: false,
      index: true,
      describe: true,
      commit: "a1",
      nodes: 3,
    });
    // An index not turned on is not described, whatever was left on the node.
    assert.equal(statusOf("x", at("x", { describe: true })).describe, false);
    // Documented with no index: its Concept is written from its docs, not its code.
    assert.deepEqual(statusOf("x", at("x", { document: true, documented: "d1", documentInputs: "i.g", documentText: "t" })), { url: "x", document: true, index: false, describe: false, documented: "d1" });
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
    for (const type of [...TYPES, "CodeIndex"]) {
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

describe("the package on a strut server", { skip: HAS_PARSER ? false : "no stakgraph with a `graph` command on PATH (set STAKGRAPH_BIN)" }, () => {
  let root: string;
  let work: string;
  let REPO: string;
  let strut: any;
  let store: any;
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

    store = new (await from<any>("store.ts")).MemoryRunStore();
    // The model that writes descriptions, stood in for through strut's hook
    // on every model it builds: it records what it was handed and answers
    // each number it was asked with what that number was. A key that is no
    // one's, so nothing reaches a provider even if the stand-in were skipped.
    process.env["ANTHROPIC_API_KEY"] = "stand-in";
    delete process.env["ANTHROPIC_BASE_URL"];
    const { registerModelWrapper } = await from<any>("extensions.ts");
    const { mockModel } = await from<any>("privacy/testing/mock-model.ts");
    const standIn = mockModel({
      turns: [
        (prompt: Array<{ role: string; content: unknown }>) => {
          const text = prompt.map((m) => (typeof m.content === "string" ? m.content : (m.content as Array<{ text?: string }>).map((part) => part.text ?? "").join(""))).join("\n");
          // A repository's Concept: what it was written from, and which call wrote it.
          if (text.includes("Write the repository's Concept")) {
            conceptPrompts.push(text);
            const name = /^Repository: (\S+)/m.exec(text)?.[1];
            const files = [...text.matchAll(/^<file path="([^"]+)">$/gm)].map((m) => m[1]).join(", ");
            const workspaces = /^Workspaces that include it: (.+)$/m.exec(text)?.[1];
            return [{ type: "text", text: JSON.stringify({ description: `About ${name}`, docs: `Written from ${files}.\n\nWorkspaces: ${workspaces}.\n\nCall ${conceptPrompts.length}.` }) }];
          }
          prompts.push(text);
          const asked = [...(text.split("Describe each of these, by its number:")[1] ?? "").matchAll(/^(\d+)\. (.+)$/gm)];
          return [{ type: "text", text: JSON.stringify({ descriptions: asked.map((m) => ({ n: Number(m[1]), description: `About ${m[2]}` })) }) }];
        },
      ],
    });
    registerModelWrapper(() => standIn);
    const { createStrut } = await from<any>("createStrut.ts");
    const { openGraphBackend } = await from<any>("graph/backend.ts");
    const { PRIVATE_NAMESPACE } = await from<any>("graph/ladybug/namespaces.ts");
    const { GraphWorkspaceStore } = await from<any>("graph/workspace-store.ts");
    const graph = await openGraphBackend({ kind: "ladybug", path: join(root, "graph.lbug"), namespace: PRIVATE_NAMESPACE }, { embeddings: false });
    strut = await createStrut({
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
