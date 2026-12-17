---
name: Code Index
description: The code of the box's repositories as graph nodes (files, functions, classes, data types, endpoints, requests, pages and tests, and what calls what), kept by the stadeum/code-graph package, and how to get from a node to its code.
---
The code of the box's repositories is in the graph as an index: a node
for each file and for each function, class, data type, endpoint, request,
page and test in it, and links for what a file contains and imports and
for what calls what. The `stadeum/code-graph` package keeps it, and brings
it up to each repository's newest commit within the half hour.

It is an index, not a copy. A node says where its code is and holds none
of it. To read the code, check the repository out (`git_checkout`, by its
https URL) at the commit the index is of, and open the node's `path` at
lines `start` to `end`. That commit is `commit` on the repository's
`CodeIndex` node: pass it as the checkout's `ref`. The default branch may
have moved on since, and the lines with it.

## Finding code

Search the graph by what the code does, or by a name or a path, and say
which type you want (`CodeFile`, `CodeFunction`) or name the domain
`code`. A search that names neither does not find code at all. A file, a class, a data type, an endpoint and a
page are found by meaning, from their descriptions. A function is found
by its name, by words in its description, and from its file or from what
calls it.

From a node, its links say more than a text search does:

- what a function calls, and what calls it (`CALLS`);
- which function handles an endpoint (`HANDLER`);
- what a file holds (`CONTAINS`) and imports (`IMPORTS`);
- which tests call a function.

## The nodes

| Type | What |
| --- | --- |
| `CodeFile` | A source file |
| `CodeFunction` | A function or a method, a method named with its class: `Calculator.add` |
| `CodeClass` | A class, or an interface or trait: its `kind` |
| `CodeDataModel` | A data type: a struct, a type alias, a schema |
| `CodeEndpoint` | An HTTP route the repository serves, by its path and `verb` |
| `CodeRequest` | An HTTP request the repository makes, by its path and `verb` |
| `CodePage` | A page of a web or mobile app |
| `CodeTest` | A test: its `kind` is unit, integration or e2e |

Each has `repo` (the repository's https address), `path`, `name`, and
`start` and `end` lines except a file, numbered as an editor numbers
them. `words` is the name split into words (`subscriptionIdOf`:
"subscription id of"), so search finds a name by any word in it. A file,
function, class, data type, endpoint and page may have a `description`.

`CodeIndex`, one for each repository by its `repo`, says which `commit`
the index is of. Only a repository a person turned the index on for
(`indexing`) is indexed: one without it has no code in the graph, so read
it from git instead. `failed` is a commit it could not be indexed at, and
`problem` why. One with `describe` has its code described as it
changes; without it, the code may have no descriptions, so find it by
name and by its links.

A repository with `document` on its `CodeIndex` has a Concept of its
own, named `owner/repo` (`stakwork/strut`), under `Codebase` and under
its workspaces' Concepts: what it is for, how to build and run it, its
layout, how it ships and where its docs are, written from its README,
AGENTS.md and manifests and kept up as they change. Open it first to
learn what a repository is.
