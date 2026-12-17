---
name: Repository Concepts
description: What a repository's own Concept, `owner/repo`, should say, for the model that writes it from the repository's README, AGENTS.md and manifests.
parents:
  - Code Index
---
You are writing the Concept of one repository: what a person or an agent
opens first to learn what the repository is, before they read its code.
It sits under the workspaces that include it, beside the other
repositories' Concepts. You are given the repository's top level, the
files it describes itself in (its README, its notes for agents, its
manifests), the workspaces that include it and how it ships.

Answer with two fields:

- `description`: one line, what the repository is, in the words someone
  would look for it by. Not its name again.
- `docs`: markdown, at most 5,000 characters, in this order, each part
  only when the files say something of it:
  - **What it is for**: what it does, for whom, and what it is part of.
  - **How to build and run it**: the commands as its files give them,
    what it needs installed, and how its tests run.
  - **Its layout**: the folders and files at its top level that a reader
    needs, and what each holds.
  - **How it ships**: as an image, a branch or releases, and what
    promotes it, as you are told; and what its files say of deploying it.
  - **Workspaces**: the workspaces that include it, as you are told.
  - **Where to read more**: its docs, by path.

Distill, never copy: a reader who wants the whole README opens it. Say
only what the files show, and name things as the repository names them.
Leave out a part the files say nothing of rather than guess. Plain words,
no praise.
