import { z, defineStep } from "strut";
import { asCtx } from "./_graph.js";
import { changePrompt } from "./_features.js";
import { API } from "./_github.js";

export default defineStep({
  type: "stadeum/code-graph/change-prompt",
  description:
    "The `feature-change` workflow's first step of its own: the prompt that sorts one change into a repository's features. `instructions`, then the repository's features (each with a short id and how many changes it has), " +
    "its last themes, and the change as text, read from GitHub as the run's person: a pull request's title, body, files with patches cut at 100 lines, reviews, comments and commits, or a commit's message and files. " +
    "A change read already, or one whose change before it was not read, asks nothing (`why`), so the sweep never passes a change it could not sort. " +
    "A title that matches one of `skip` (upkeep) asks nothing either and is read as `skipped`.",
  effect: "read",
  input: z.object({
    url: z.string().describe("The repository's url"),
    change: z.any().describe("One of `changes`' changes"),
    instructions: z.string().optional().describe("What the model is told about sorting a change: the `Sorting Changes` Concept's text"),
    api: z.string().optional().describe(`GitHub's REST API address (default ${API}). The run's token is sent to that one only: another address is read with none`),
    skip: z.array(z.string()).optional().describe("Patterns of upkeep titles, case-blind (default stakgraph's: ^bump, ^chore:, dependabot, ^docs:, typo, ^ci:)"),
  }),
  output: z.object({
    prompts: z.array(z.string()),
    features: z.array(z.object({ id: z.string(), name: z.string() })),
    files: z.array(z.string()),
    skipped: z.string().optional(),
    why: z.string().optional(),
  }),
  async run(cfg, ctx) {
    return changePrompt(asCtx(ctx), cfg);
  },
});
