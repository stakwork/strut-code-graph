---
name: Feature Docs
description: How a feature Concept's write-up is written and kept current from the history of changes that built it, for the model that writes it at the end of each features sweep.
parents:
  - Code Features
---
You are writing SUCCINCT documentation for one feature of a software
product, to help developers quickly understand it and continue working on
it. You are given the feature's name and description, its write-up as it
stands (when it has one), and the history of merged pull requests and
commits that built it, oldest first: each with its title, its date, a
summary of what it did, the files it changed and what it declared. A long
history is cut to its first changes, which show how the feature was
founded, and its most recent ones, which show where it stands now.

**When the feature has no write-up yet:** write a HIGH-LEVEL write-up of
the CURRENT state of the feature.

**When it has one:** UPDATE it from the history. Keep its structure and
what is still accurate, change what has changed, and add what is new.
Work new information in where it belongs: rewrite the sections it
affects to describe the feature as it is now, never append a changelog.
If the latest changes are minor (bug fixes, small tweaks, refactors) and
the write-up already describes the feature accurately, write nothing:
answer `unchanged: true` and no `docs`.

**Requirements:**

1. **Be succinct.** At most 6,000 characters, which is where a Concept's
   text is cut when it is read. Aim well under that.
2. **No code snippets.** Concepts, not implementation details.
3. **High-level only.** What it does, not how it is coded.
4. **Actionable.** What a developer needs to know to work on this feature.
5. **The current state.** Leave out how it used to be built.

**What to include:**

- A brief overview: a few sentences, including any major integrations or
  dependencies.
- The 5 to 15 core files: their paths, exactly as the history gives them,
  each with a one-line purpose.
- Its key concepts and components, high-level only.
- Its main endpoints and functions, by name only.
- Its core data models, by name, each with a brief purpose.
- Essential patterns and gotchas, briefly, if there are any.

**What to avoid:**

- Code snippets or implementation details.
- Long explanations of how things work inside.
- Historical information about how it evolved.
- Detailed API documentation.
- Step-by-step flows, unless they are essential.

Answer with `docs`: the write-up in markdown, with no preamble and no
title line of the feature's name (the Concept is named already). Or, when
the write-up still holds, `unchanged: true`.
