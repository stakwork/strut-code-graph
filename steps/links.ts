import { z, defineStep } from "strut";
import { asCtx } from "./_graph.js";
import { links } from "./_features.js";

export default defineStep({
  type: "stadeum/code-graph/links",
  description:
    "The `feature-sweep` workflow's last step: put every link of a repository's features and changes to its code right, by repository and path. " +
    "Each feature `MODIFIES` each `CodeFile` its changes touched or its first list named, with `importance` from 0 to 1 (the share of its changes that touched the file × 0.49, or 0.5 + share × 0.5 when its write-up names the file; 1 for its first list's files); " +
    "each `CodeChange` `MODIFIES` each file it changed; each feature is under the repository's Concept. A missing link is written (an index rebuilt from nothing gets its links back), one no longer wanted is taken out, " +
    "and the features in `touched` are weighed again. A path the index does not hold is passed by (`missing`).",
  effect: "write",
  input: z.object({
    url: z.string().describe("The repository's url"),
    touched: z.array(z.string()).optional().describe("Features whose history or write-up changed this run, by name: their links are weighed again"),
  }),
  output: z.object({
    features: z.number(),
    linked: z.number(),
    weighed: z.number(),
    unlinked: z.number(),
    changes: z.number(),
    placed: z.number(),
    missing: z.number(),
  }),
  async run(cfg, ctx) {
    return links(asCtx(ctx), cfg);
  },
});
