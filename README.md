# strut-code-graph

An index of the code in your box's repositories, kept in strut's graph and
brought up to date with every commit: files, functions, classes, data
types, endpoints, requests, pages and tests, and what contains, imports and
calls what.

It is an index over git, not a copy of it. A node says where a piece of code
is (its repository, path and lines) and carries a hash of its text. The text
is read from the repository when it is wanted. So dozens of repositories fit
in one graph, and a commit costs what it changed.

The parser is [stakgraph](https://github.com/stakwork/stakgraph)'s CLI: its
`graph` command prints every node and link of a checkout with no source
text. Strut writes the graph.

## What it ships

| Part | What |
| --- | --- |
| `graph/CodeFile.yaml` … `CodeTest.yaml` | Eight graph types for a repository's code, and the links between them |
| `graph/CodeIndex.yaml` | How far one repository's index has come: the commit it is of, or the commit a pass failed on and why |
| `workflows/check.yaml` | Every 15 minutes (`schedules:` in `strut.yaml`): `pending`, then `ingest` on each repository it names |
| `workflows/ingest.yaml` | One repository, brought up to its head. Its `params` say which paths are left out and the largest file parsed |
| `workflows/forget.yaml` | Started when a `Repository` is deleted (`on:` in `strut.yaml`): its index goes with it |
| `steps/pending.ts`, `ingest.ts`, `forget.ts` | The three steps |
| `steps/_graph.ts` | What they share: the types and links kept, and a pass |

## The types

| Type | From the parser's | Notes |
| --- | --- | --- |
| `CodeFile` | File | `skipped` says why a file was not parsed |
| `CodeFunction` | Function | A method is named with its class: `Calculator.add` |
| `CodeClass` | Class, Trait | `kind`: class or trait |
| `CodeDataModel` | Datamodel | |
| `CodeEndpoint`, `CodeRequest` | Endpoint, Request | Named by path, with `verb` |
| `CodePage` | Page | |
| `CodeTest` | UnitTest, IntegrationTest, E2etest | `kind`: unit, integration or e2e |

Every one has `code_id` (its identity), `repo` (the repository's address),
`path`, `name`, `hash`, and `start` and `end` lines except a file. The
parser's variables, import blocks, directories and libraries are not
indexed.

Links: a file `CONTAINS` what is in it and `IMPORTS` what it imports; a
function or a test `CALLS` functions, requests and endpoints; an endpoint's
`HANDLER` is a function; a class `IMPLEMENTS` a trait; a page `RENDERS`
components.

Nothing is embedded yet: nodes are found by name and path. Descriptions,
and vectors for them, are the next piece.

## Reading the code a node points at

A node's text is lines `start` to `end` of `path` in `repo`, at the commit
on the repository's `CodeIndex` node. Strut's `git/checkout` gives a working
copy of it.

`code_id` is a hash of the repository's address and of the node's type,
path and name. It is a hash because strut compares identities with case and
punctuation taken out, and `fooBar` and `foo_bar` are two functions.

## How a pass works

1. `pending` lists the repositories whose `head` (on their `Repository`
   node) is not the commit their `CodeIndex` is of.
2. `ingest` checks that commit out with strut's `git/checkout`, as the
   person the run is, and runs `stakgraph --json graph .` in it.
3. It reads the nodes the graph holds for the repository and writes the
   difference: a new node is created, one whose `hash` or lines changed is
   updated, one that is gone is deleted.
4. Links are compared only for nodes whose `links` hash changed. That hash
   is written after the links are, so a pass that died half way is finished
   by the next one.
5. It records the commit on `CodeIndex`.

A node's identity has no line number, so code that only moved keeps its
node. A pass over an unchanged commit writes nothing.

A pass that fails is recorded on `CodeIndex` (`failed`, `problem`) and is
not tried again until the repository's head moves.

## What it needs

- **`Repository` nodes**, with `url` and `head`. stadeum/code keeps them;
  this package reads them by type name and requires no package.
- **stakgraph on the server's PATH**, with the `graph` command
  (stakwork/stakgraph#1876). `requires.binaries` in `strut.yaml` names it,
  so strut reports it when it is missing, and `check` then indexes nothing
  and says why.
- **A graph**: Neo4j or a LadybugDB file.

## Tests

```bash
STRUT_DIR=../strut STAKGRAPH_BIN=/path/to/stakgraph npm test
```

`package.test.ts` installs the package from this directory into a strut
started in the same process, on a LadybugDB file, and indexes a small
repository on this machine through two commits. Without a stakgraph that has
`graph`, those tests skip themselves and the planning tests still run.
