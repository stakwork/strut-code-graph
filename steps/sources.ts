import { z, defineStep } from "strut";
import { asCtx } from "./_graph.js";
import { sources } from "./_document.js";

export default defineStep({
  type: "stadeum/code-graph/sources",
  description:
    "The `document` workflow's first step of its own: say what to ask the model for the Concept of each repository whose `document` a person turned on, or of the one named. " +
    "A repository's Concept, named `owner/repo`, is written from its sources: its top level and its README, AGENTS.md and manifests at its head (strut's git/checkout, as the person the run is), " +
    "and the workspaces that include it and how it ships. One whose sources changed since its Concept was written gets a prompt: `instructions`, then the sources. " +
    "One whose sources did not change is only put where it belongs: under `Codebase` and the Concept of each workspace that includes it. " +
    "A Concept someone edited, or that is someone else's, is left alone (`edited`).",
  effect: "write",
  input: z.object({
    url: z.string().optional().describe("The repository's url, as its Repository node holds it. None: every one whose `document` is on"),
    instructions: z.string().optional().describe("What the model is told a repository's Concept says: the `Repository Concepts` Concept's text"),
    files: z.array(z.string()).optional().describe("The files at a repository's top level its Concept is written from, whatever their case. Default: README, AGENTS.md, CLAUDE.md and the common manifests"),
  }),
  output: z.object({
    prompts: z.array(z.string()),
    asked: z.array(z.object({ url: z.string(), name: z.string(), head: z.string(), inputs: z.string() })),
    unchanged: z.array(z.string()),
    edited: z.array(z.string()),
    skipped: z.array(z.object({ url: z.string(), why: z.string() })),
  }),
  async run(cfg, ctx) {
    return sources(asCtx(ctx), cfg);
  },
});
