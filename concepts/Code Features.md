---
name: Code Features
description: The Concepts of a repository's features (what people can do with that piece of the product), each under the repository's own Concept and linked to its source files, kept up by the stadeum/code-graph package as pull requests merge.
parents:
  - Code Index
---
A repository someone turned Features on for (the Code app's Map its
features) has a Concept for each of its features: something people can
do with the product, such as "Real-time Chat" or "Payment Processing". Each
sits under the repository's own Concept, `owner/repo`, which sits under
`Codebase`, and is named with its repository, `<Feature> (owner/repo)`:
`Real-time Chat (stakwork/sphinx)`.

## What a feature Concept holds

- `description`: one line, what the feature does for people.
- `docs`: its write-up, when it has one: an overview, its core files and
  what each is for, its main parts, endpoints and data models.
- Links to its source files: `MODIFIES` to the `CodeFile` nodes of the
  code index, each with `importance` from 0 to 1. Search finds the
  Concepts about some code with `linked: "MODIFIES>CodeFile"`.
- Its history: each merged pull request, and each commit made straight to
  the default branch, is a `CodeChange` node (its title, what it did in a
  sentence, the files it changed, its themes) with `TOUCHES` to each
  feature it belongs to and `MODIFIES` to each file it changed. Follow
  `TOUCHES` back from a feature to read why it is as it is.

## How they are made and kept

The `features` workflow, every 15 minutes, takes one repository whose
switch is on and whose code moved:

1. **Once, the first list.** An agent explores a checkout of the
   repository, starting from what the index knows of it (its Concept, its
   files and their descriptions, its endpoints and pages), and names its
   features and the main files of each, as `Finding Features` says. The
   sweep then reads the last ten days of changes. Both can be chosen as
   Features is turned on: how many days back, and fewer or more features
   than the repository's size gives.
2. **Then each change, oldest first.** Each new merged pull request and
   commit is read from GitHub, and one model call says which features it
   belongs to, which new feature it starts, and whose description it
   changes, as `Sorting Changes` says. Upkeep (a version bump, a chore,
   dependabot, docs, a typo, CI) is recorded with no call.
3. **Then the write-ups and links.** Each feature a change touched gets its
   write-up written again from its history, as `Feature Docs` says, or
   kept when the model says it still holds. Then every link of the
   repository's features and changes to its files is put right: a file's
   importance is the share of the feature's changes that touched it,
   higher when its write-up names the file, and 1 for the files the first
   list named.

A feature someone edited is never rewritten: its history still grows. A
switch turned off stops the updates and leaves the Concepts as they are. A
repository that leaves the box takes its features and changes with it,
except a feature someone edited.
What it has cost is on the repository's `CodeIndex`, `features_spent`.
