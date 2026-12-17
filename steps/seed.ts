import { z, defineStep } from "strut";
import { asCtx } from "./_graph.js";
import { seed } from "./_features.js";

export default defineStep({
  type: "stadeum/code-graph/seed",
  description:
    "Write a repository's first list of features, the agent's answer `{ features: [{ name, description, docs, files }] }` (its `object`, beside its `cost`): a Concept for each, `<Feature> (owner/repo)`, under the repository's Concept, " +
    "linked to the `CodeFile` nodes it named by repository and path (`MODIFIES`, `importance` 1), which are kept as its first list (`feature_files`) so the links are written again after the index is rebuilt. A name that is someone else's Concept already is left alone (`taken`). " +
    "Then the sweep reads from `lookback_days` back: the repository's own, when a person chose one, else this. An agent that did not answer lists nothing, and the repository waits for its head to move. " +
    "Answers which repositories to sweep now: `sweep` as `seed-prompt` gave it, and each one just listed.",
  effect: "write",
  input: z.object({
    asked: z.object({ url: z.string(), head: z.string().optional() }).optional().describe("`seed-prompt`'s `asked`: the repository its prompt lists. None: nothing was asked"),
    answer: z.any().optional().describe("What the agent answered: its output, `{ object, cost }`"),
    sweep: z.array(z.string()).optional().describe("`seed-prompt`'s `sweep`: repositories listed already"),
    lookback_days: z.number().int().nonnegative().optional().describe("How far back the first sweep reads, in days, when the repository has no `lookback_days` of its own (default 10)"),
  }),
  output: z.object({
    sweep: z.array(z.string()),
    listed: z.array(z.string()),
    taken: z.array(z.string()),
    linked: z.number(),
    failed: z.array(z.object({ url: z.string(), why: z.string() })),
    cost: z.number(),
  }),
  async run(cfg, ctx) {
    return seed(asCtx(ctx), cfg);
  },
});
