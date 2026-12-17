# strut-code-graph

An index of the code in the box's repositories a person turns it on for,
kept in strut's graph and brought up to date with every commit: files,
functions, classes, data types, endpoints, requests, pages and tests, and
what contains, imports and calls what. And, for each repository a person
turns it on for, a Concept of its own, `owner/repo`, written from its
README, AGENTS.md and manifests and kept up as they change.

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
| `graph/CodeIndex.yaml` | How far one repository's index has come: the commit it is of, or the commit a pass failed on and why; what its Concept was written from; and a person's three settings for it (below) |
| `workflows/check.yaml` | Every 15 minutes (`schedules:` in `strut.yaml`): `pending`, then `forget` on each repository whose index was turned off and `ingest` on each one it names |
| `workflows/ingest.yaml` | One repository, brought up to its head. Its `params` say which paths are left out, the largest file parsed, and the most parsed in one repository |
| `workflows/forget.yaml` | Started when a `Repository` is deleted (`on:` in `strut.yaml`): its index goes with it, and its Concept unless someone edited it |
| `workflows/describe.yaml` | Writes a description for each file and for what is in it, with a model. Every 15 minutes for a repository whose descriptions are on, or run by a person for any one (below) |
| `workflows/document.yaml` | Writes a repository's Concept, `owner/repo`, with a model. Every 15 minutes for each repository whose `document` is on and whose sources changed, or run by a person for any one (below) |
| `concepts/Code Index.md` | The `Code Index` page: what the index holds and how to get from a node to its code, for a person or an agent |
| `concepts/Code Descriptions.md` | The `Code Descriptions` page, under it: what the model is told a good description is. Change the page to change what is written |
| `concepts/Repository Concepts.md` | The `Repository Concepts` Concept, under it too: what the model is told a repository's Concept says. Change it to change what is written |
| `concepts/Code Questions.md` | The `Code Questions` page, a kind of job under strut's `Job`: a question about a repository's code, answered from its index first. `job:` in `strut.yaml` gives the job agent `indexes`, to see which repositories are indexed |
| `steps/pending.ts`, `ingest.ts`, `forget.ts` | The index's three steps |
| `steps/indexes.ts`, `settings.ts` | Each repository's index and Concept as a person sees them, and turning its Concept, its index or its descriptions on or off: what stadeum/code's app calls |
| `steps/prompts.ts`, `descriptions.ts` | `describe`'s two: what to ask the model, and writing what it answered |
| `steps/sources.ts`, `documents.ts` | `document`'s two: what each Concept is written from and what to ask, and writing what the model answered as Concepts |
| `steps/_graph.ts`, `_describe.ts`, `_document.ts` | What they share: the types and links kept and a pass; a file cut into prompts and an answer read; a repository's sources and its Concept |

## The types

| Type | From the parser's | Notes |
| --- | --- | --- |
| `CodeFile` | File | `skipped` says why a file was not parsed |
| `CodeFunction` | Function | A method is named with its class: `Calculator.add` |
| `CodeClass` | Class, Trait | `kind`: class or trait. A TypeScript interface is one, a trait |
| `CodeDataModel` | Datamodel | Not one the parser reads twice: it reads an interface as a Trait and again as a Datamodel at the same file, name and lines, and the index keeps the trait alone, its links included (`repeats`). 227 of strut's interfaces came out twice before |
| `CodeEndpoint`, `CodeRequest` | Endpoint, Request | Named by path, with `verb` |
| `CodePage` | Page | |
| `CodeTest` | UnitTest, IntegrationTest, E2etest | `kind`: unit, integration or e2e |

Every one has `code_id` (its identity), `repo` (the repository's address),
`path`, `name`, `hash`, and `start` and `end` lines except a file. The
parser's variables, import blocks, directories and libraries are not
indexed.

`words` is the name as the words in it, lower case: `subscriptionIdOf` is
"subscription id of", `Calculator.plus` "calculator plus", `foo_bar` "foo
bar". Search reads it with the name, since strut's keyword index takes
`subscriptionIdOf` as one word, and "subscription id" never found it (seen
on peel, 2026-12-08). It is left off a name that reads the same as words.

A type's searched fields are set when the type is first installed: an
upgrade adds new attributes but never changes `index`. So a box that had
0.4.0 or older needs its Code types dropped before 0.5.0 searches `words`,
and its repositories indexed again.

All of them are in the graph domain `code`, not the default `entity`, and
all declare `untyped_search: false`. So a search that names one of these
types, or the `code` domain, reads only code; a search that names another
type does not read through it; and a search that names no type leaves code
out, so a repository's thousands of names do not crowd out everything else.
`untyped_search` and `erase_on_delete` each need a strut that has them
(stakwork/strut#1124 and #1125): an older one refuses the package.

Links: a file `CONTAINS` what is in it and `IMPORTS` what it imports; a
function or a test `CALLS` functions, requests and endpoints; an endpoint's
`HANDLER` is a function; a class `IMPLEMENTS` a trait; a page `RENDERS`
components.

A file, function, class, data type, endpoint and page may have a
`description`, written by `describe`. A file, class, data type, endpoint
and page are embedded, so they are found by meaning. A function is not: a
repository has too many for a vector each. It is found by its name, by
words in its description, and from its file and what calls it. A request
and a test have no description.

## Reading the code a node points at

A node's text is lines `start` to `end` of `path` in `repo`, at the commit
on the repository's `CodeIndex` node. Strut's `git/checkout` gives a working
copy of it.

`code_id` is a hash of the repository's address and of the node's type,
path and name. It is a hash because strut compares identities with case and
punctuation taken out, and `fooBar` and `foo_bar` are two functions.

## How a pass works

1. `pending` lists the repositories a person turned the index on for
   whose `head` (on their `Repository` node) is not the commit their
   `CodeIndex` is of.
2. `ingest` checks that commit out with strut's `git/checkout`, as the
   person the run is, and measures it from git's own listing: the files
   not left out and under `max_file_size`. Over `max_repo_size` (100 MB) it
   stops there (below). Otherwise it runs `stakgraph --json graph .` in it.
3. It reads the nodes the graph holds for the repository and writes the
   difference: a new node is created, one whose `hash` or lines changed is
   updated, one that is gone is erased.
4. Links are compared only for nodes whose `links` hash changed. That hash
   is written after the links are, so a pass that died half way is finished
   by the next one.
5. It records the commit on `CodeIndex`.

A node's identity has no line number, so code that only moved keeps its
node. A pass over an unchanged commit writes nothing.

A deleted node is removed for good, not hidden: every type declares
`erase_on_delete: true`, since the index can always be built again from
git. So nothing piles up when code is removed or a repository leaves. A
repository put back is indexed from nothing, and its descriptions are
written again.

A pass that fails is recorded on `CodeIndex` (`failed`, `problem`) and is
not tried again until the repository's head moves.

The size limit is there because the parser holds a repository's whole
graph at once, and strut reads it as one string, so a pass over something
the size of an operating system's source (Android's frameworks/base:
1.4 GB and over 45,000 files) would take the server's memory. Measured
with stakgraph v0.4.425 (2026-12-08): strut's 31 MB parsed in 111 s and
took 0.80 GB at its peak, hive's 45 MB in 207 s and 1.06 GB, about 19 MB
of memory for each MB of files. So the limit is about 2 GB for the
parser, and frameworks/base would want some 27 GB. Such a repository
fails with `problem` "too large to index", which the Code app shows under
its switch. The limit counts every file not left out, code or not, since a
person can see that number in git and nothing guesses which files the
parser reads. Raise `max_repo_size` in `ingest`'s params to index one
anyway, on a server with the memory for it. The checkout is made before
the limit is checked, so a repository over it is still fetched once.

## Descriptions

`describe` takes one repository and writes a description for whatever in
its index has none, or has changed since its description was written
(`described` on a node is the `hash` its description is of):

1. `prompts` takes up to `max_files` files with something stale in them,
   reads each at the indexed commit and writes one prompt for it: the
   `Code Descriptions` page, the file with its lines numbered, and each
   stale thing by number. A file over 60,000 characters is several prompts,
   cut at line ends; nothing is cut off.
2. Strut's `llm` step makes one call for each prompt, four at a time. The
   call is the workflow's own step, so a run shows each one and what it
   cost. A call that fails twice is logged and left out.
3. `descriptions` writes each answer onto its node.

One run describes up to 100 files and says how many are `left`. `params`
in the workflow set the model (`sonnet`) and that number, and
`maxRunCostUsd` in `strut.yaml` caps a run at $5.

A first pass over a large repository is real money, so descriptions are
off until a person turns them on for a repository (next section).
`indexes` says what a first pass costs at $0.02 for each indexed file
(`COST_PER_FILE`, `files` counted in the graph): `describe` makes a call
for each file, so the count of files is what tells, not their size.
Measured on 2026-12-08 with `sonnet`, first passes on peel:

| Repository | Files | Cost | A file | A megabyte |
| --- | --- | --- | --- | --- |
| stakwork/strut | 1,841 | $39.57 | $0.021 | $1.71 |
| stakwork/stadeum | 265 | $4.06 | $0.015 | $0.31 |
| this repository | 8 | $0.149 | $0.019 | $1.74 |

An estimate by size had said $23.40 for stadeum, then $8 for strut. After
the first pass a commit costs what it changed.

With no `url`, as its schedule runs it, `describe` takes the first
repository whose descriptions are on and that is not described at the
commit its index is of: one repository a run, so the cap holds for each.
`descriptions` then records on its `CodeIndex` what the run cost
(`spent`, added up) and, once no file is left, `described`: the commit the
descriptions are of. A run whose every call failed records no commit and
is tried again at the next one; what failed beside answers waits for the
next commit. With nothing turned on, a run reads one page and the
`CodeIndex` nodes and asks the model nothing.

## A repository's Concept

`document` writes a Concept for each repository whose `document` is on,
named `owner/repo` (the last two parts of its address): one line on what
the repository is, and docs on what it is for, how to build and run it,
its layout, how it ships, which workspaces include it and where its docs
are. The `Repository Concepts` Concept says what to write.

1. `sources` reads what the Concept is written from: the repository's top
   level and the files of `params.files` there (its README, AGENTS.md,
   CLAUDE.md and the common manifests, whatever their case, each cut at
   40,000 characters) at its head, through strut's `git/checkout`; and
   from the graph, the workspaces that include it and how it ships (on its
   `Repository` and `Workspace` nodes, stadeum/code's).
2. Strut's `llm` step makes one call for each Concept to write, four at a
   time, `sonnet` by default (`params.model`). `maxRunCostUsd` caps a run
   at $5.
3. `documents` writes each answer: a new Concept the first time, the same
   one changed in place after that (strut's `graph/edit-node`, `edits` for
   its docs), so its history keeps each version. Then it is put under
   `Codebase` and under the Concept of each workspace that includes the
   repository (`<workspace> workspace`, which stadeum/pods writes at a
   bake), and out from under the Concept of a workspace that no longer
   does, when the box has them. A link from any other Concept is left as
   it is.

When it is written again is decided by a hash of what it is written from,
never a timer: `document_inputs` on the repository's `CodeIndex` is a hash
of its files and one of what the graph says of it. A head that moved is
read again, and the Concept is written only when the hash changed; a head
that did not move is not read at all, and a change to its workspaces or
how it ships is seen from the graph alone. A run with nothing changed asks
the model nothing, and only puts each Concept where it belongs (under a
workspace's Concept made since, say).

A Concept someone edited is never written over: `document_text` on the
`CodeIndex` is a hash of its text as `document` last wrote it, and a
Concept whose text is not that, or one of that name it never wrote, is
left alone and said to be `edited` (`indexes`). Put back as it was
written, it is the package's again.

A repository that leaves the box takes its Concept with it (`forget`),
unless someone edited it. Turned off, a Concept is no longer written, and
stays as it is.

## Turning it on and off

Three settings for each repository, on its `CodeIndex` node, which
stadeum/code's app shows in a repository's settings (`indexes` reads them
with what the index holds and the repository's Concept, `settings` changes
them, as the person):

- **Document**, off until a person turns it on (`document`). Turned on,
  the next `document` writes the repository's Concept, and keeps it up as
  its sources change. It needs no index: it is written from the
  repository's own docs. `indexes` says the commit its files were read at
  (`documented`), its name once written (`concept`), and `edited` when it
  is left alone.

- **Index**, off until a person turns it on (`indexing`). Turned on, the
  next `check` indexes the repository. Turned off, the next `check` takes
  its index out of the graph, descriptions and all, and keeps the
  `CodeIndex`. Off by default because a box's repositories are not all
  code anyone wants indexed (a fork of an operating system), and a pass
  takes a checkout, a parse and the graph's room.
- **Descriptions**, off unless a person turns them on (`describe`), and
  only for an indexed repository. `indexes` says what a first pass would
  cost (`estimate`, from `bytes`, the size of the files indexed, which
  `ingest` reads from git), and what the descriptions have cost so far
  (`spent`).

## What it needs

- **`Repository` nodes**, with `url` and `head`. stadeum/code keeps them;
  this package reads them by type name and requires no package. A
  repository's Concept also reads stadeum/code's `Workspace` nodes and
  `Codebase`, and stadeum/pods' workspace Concepts, when the box has them.
- **stakgraph on the server's PATH**, with the `graph` command
  (stakwork/stakgraph#1876). `requires.binaries` in `strut.yaml` names it,
  so strut reports it when it is missing, and `check` then indexes nothing
  and says why.
- **A graph**: Neo4j or a LadybugDB file.
- **A model**, for `describe` only: whichever strut's `llm` step reaches.

## Tests

```bash
STRUT_DIR=../strut STAKGRAPH_BIN=/path/to/stakgraph npm test
```

`package.test.ts` installs the package from this directory into a strut
started in the same process, on a LadybugDB file, and indexes and describes
a small repository on this machine through two commits. The model is stood
in for: it records each prompt and answers every number it was asked.
Without a stakgraph that has `graph`, those tests skip themselves and the
planning tests still run.
