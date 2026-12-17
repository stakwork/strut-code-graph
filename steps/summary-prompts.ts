import { z, defineStep } from "strut";
import { asCtx } from "./_graph.js";
import { summaryPrompts } from "./_features.js";

export default defineStep({
  type: "stadeum/code-graph/summary-prompts",
  description:
    "The write-ups' first step, at the end of the `feature-sweep` workflow: one prompt for each feature a change touched this run (`apply`'s answers: `touched`, `created`, `updated`), " +
    "from `instructions`, the feature's name, description and current write-up, and its history, the `CodeChange` nodes that TOUCH it (all of them, or the first 8 and the last 100), each with its title, date, summary and files. " +
    "A feature someone edited is not asked about (`edited`). `asked` says which feature each prompt is about; `features` lists every feature touched.",
  effect: "read",
  input: z.object({
    url: z.string().describe("The repository's url"),
    applied: z.array(z.any()).optional().describe("What `apply` answered for each change this run: the `sort` foreach's outputs"),
    instructions: z.string().optional().describe("What the model is told about writing a write-up: the `Feature Docs` Concept's text"),
  }),
  output: z.object({
    prompts: z.array(z.string()),
    asked: z.array(z.object({ name: z.string() })),
    features: z.array(z.string()),
    edited: z.array(z.string()),
  }),
  async run(cfg, ctx) {
    return summaryPrompts(asCtx(ctx), cfg);
  },
});
