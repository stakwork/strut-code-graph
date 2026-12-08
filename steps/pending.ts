import { z, defineStep } from "strut";
import { asCtx, pending } from "./_graph.js";

export default defineStep({
  type: "stadeum/code-graph/pending",
  description:
    "The `check` workflow's first step: name the box's repositories whose code is not indexed at their head, for `ingest`, and the ones whose index a person turned off that still hold one, for `forget`. " +
    "A repository is one once its head is known (another package keeps the `Repository` nodes), until its index is at that commit; one whose pass failed waits for its head to move, and one turned off is not indexed. " +
    "With some waiting and no stakgraph on this server, names none and says why.",
  effect: "read",
  input: z.object({}),
  output: z.object({
    ingest: z.array(z.string()),
    forget: z.array(z.string()),
    waiting: z.number().optional(),
    problem: z.string().optional(),
  }),
  async run(_cfg, ctx) {
    return pending(asCtx(ctx));
  },
});
