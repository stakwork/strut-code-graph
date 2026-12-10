---
name: Code Questions
description: A question about the code of one of the box's repositories (where something is done, how it works, what calls what), answered from its code index when it has one, then its files. Changes nothing.
parents:
  - Job
---
A question about a repository's code: where something is done, how it
works, what calls what, whether it holds up. The answer rests on the code
itself: quote it by path and line.

## Is it indexed?

Call `stadeum_code_graph_indexes` with the repository's https address. A
repository with a `commit` is indexed at that commit: every file,
function, class, data type, endpoint, page and test in it is a node (the
`Code Index` page says what each one holds). With no `commit`, or `index`
off, there is no index: read its files (below) and search them with
`fulltext_search`.

## Find it in the index

Search by what the code does, in plain words, or by a name:
`graph_graph_search` with `domains: "code"`, or a type (`CodeFunction`,
`CodeFile`, `CodeEndpoint`). A search that names neither finds no code.
Leave tests out with `exclude` unless the question is about them.

From what you find, follow its links: what a function calls and what calls
it (`CALLS`), which function serves an endpoint (`HANDLER`), what a file
holds (`CONTAINS`). A search ranks the likeliest; it does not list every
place. When the answer needs every place a thing is done, search the
files for the names you found.

## Read the code

A node's `path` and its lines `start` to `end` are of the index's commit.
Read them in the repository's checkout in your directory, or check it out
with `git_checkout` at that commit when it is not there.
