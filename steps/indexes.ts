import { z, defineStep } from "strut";
import { asCtx, parserProblem, statuses } from "./_graph.js";
import { estimate } from "./_describe.js";
import { withConcepts } from "./_document.js";
import { status } from "./_status.js";

export default defineStep({
  type: "stadeum/code-graph/indexes",
  description:
    "Each of the box's repositories' code index, or the ones named: whether it is documented, indexed and described and its features mapped, its Concept, the commit the index is of and what it holds, " +
    "a pass that failed, the commit its descriptions are of, what describing it costs, and how many features it has, how far their sweep has read and what they cost. `problem` says why this server indexes nothing (no stakgraph).",
  effect: "read",
  input: z.object({
    repositories: z.array(z.string()).optional().describe("The repositories' urls. None: every one"),
  }),
  output: z.object({
    repositories: z.array(status),
    problem: z.string().optional(),
  }),
  async run(cfg, ctx) {
    const c = asCtx(ctx);
    const repositories = (await withConcepts(c, await statuses(c, cfg.repositories))).map((s) => ({ ...s, ...(s.files === undefined ? {} : { estimate: estimate(s.files) }) }));
    const problem = repositories.some((r) => r.index) ? await parserProblem(c) : undefined;
    return { repositories, ...(problem ? { problem } : {}) };
  },
});
