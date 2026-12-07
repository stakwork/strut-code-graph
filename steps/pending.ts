import { z, defineStep } from "strut";
import { asCtx, pending } from "./_graph.js";

export default defineStep({
  type: "stadeum/code-graph/pending",
  description:
    "The `check` workflow's first step: name the box's repositories whose code is not indexed at their head, for `ingest`. " +
    "A repository is one once its head is known (another package keeps the `Repository` nodes), until its index is at that commit; one whose pass failed waits for its head to move. " +
    "With some waiting and no stakgraph on this server, names none and says why.",
  effect: "read",
  input: z.object({}),
  output: z.object({
    ingest: z.array(z.string()),
    waiting: z.number().optional(),
    problem: z.string().optional(),
  }),
  async run(_cfg, ctx) {
    return pending(asCtx(ctx));
  },
});
