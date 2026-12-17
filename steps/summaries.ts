import { z, defineStep } from "strut";
import { asCtx } from "./_graph.js";
import { summaries } from "./_features.js";

export default defineStep({
  type: "stadeum/code-graph/summaries",
  description:
    "The write-ups' last step: write each answer, `{ docs }` or `{ unchanged: true }`, as its feature's write-up (`docs`), in place, and keep the hash of its text in the repository's `feature_text`. " +
    "A feature someone edited since the sweep last wrote it is left alone (`edited`); an answer that says nothing is `failed`, and the feature waits for its next change. " +
    "Each call's cost is added to the repository's `features_spent` as its answer is read.",
  effect: "write",
  input: z.object({
    url: z.string().describe("The repository's url"),
    asked: z.array(z.object({ name: z.string() })).optional().describe("`summary-prompts`' `asked`"),
    answers: z.array(z.any()).optional().describe("What each call answered, beside `asked`"),
    edited: z.array(z.string()).optional().describe("`summary-prompts`' `edited`: reported with the rest"),
  }),
  output: z.object({
    written: z.array(z.string()),
    unchanged: z.array(z.string()),
    edited: z.array(z.string()),
    failed: z.array(z.object({ name: z.string(), why: z.string() })),
    cost: z.number(),
  }),
  async run(cfg, ctx) {
    return summaries(asCtx(ctx), cfg);
  },
});
