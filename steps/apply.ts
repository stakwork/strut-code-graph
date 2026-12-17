import { z, defineStep } from "strut";
import { asCtx } from "./_graph.js";
import { apply } from "./_features.js";

export default defineStep({
  type: "stadeum/code-graph/apply",
  description:
    "The `feature-change` workflow's last step: write one change as the model sorted it, `{ actions, existing, create, update, themes, summary, reasoning, declarations? }`. " +
    "Its `CodeChange`, `TOUCHES` each feature it belongs to and `MODIFIES` each indexed file it changed; a feature it starts, `<Feature> (owner/repo)`, under the repository's Concept; " +
    "a description it changes, unless someone edited that feature (`edited`). Then the sweep's checkpoint moves past it, its cost is added to the repository's, and once no change is left the head is recorded as swept. " +
    "A change passed by as upkeep is recorded with `skipped` and no features. A call that did not answer writes nothing: the next run reads that change again.",
  effect: "write",
  input: z.object({
    url: z.string().describe("The repository's url"),
    change: z.any().describe("One of `changes`' changes"),
    features: z.array(z.object({ id: z.string(), name: z.string() })).optional().describe("`change-prompt`'s `features`"),
    files: z.array(z.string()).optional().describe("`change-prompt`'s `files`"),
    answer: z.any().optional().describe("What the call answered. None: it was not asked, or failed"),
    skipped: z.string().optional().describe("`change-prompt`'s `skipped`"),
    why: z.string().optional().describe("`change-prompt`'s `why`: nothing is written"),
  }),
  output: z.object({
    change: z.string(),
    read: z.boolean(),
    why: z.string().optional(),
    skipped: z.string().optional(),
    touched: z.array(z.string()),
    created: z.array(z.string()),
    updated: z.array(z.string()),
    edited: z.array(z.string()),
    taken: z.array(z.string()),
    cost: z.number(),
  }),
  async run(cfg, ctx) {
    return apply(asCtx(ctx), cfg);
  },
});
