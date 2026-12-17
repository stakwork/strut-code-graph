import { z, defineStep } from "strut";
import { asCtx, forget } from "./_graph.js";
import { forgetConcept } from "./_document.js";

export default defineStep({
  type: "stadeum/code-graph/forget",
  description:
    "The `forget` workflow's step: take one repository's index out of the graph, every node of its code and how far its index had come. " +
    "For a repository that left the box, its Concept goes too, unless someone edited it.",
  effect: "write",
  input: z.object({ url: z.string().describe("The repository's url") }),
  output: z.object({ url: z.string(), removed: z.number(), concept: z.string().optional().describe("The repository's Concept, deleted with it") }),
  async run(cfg, ctx) {
    const c = asCtx(ctx);
    // First, while its CodeIndex still says what its Concept was written as.
    const concept = await forgetConcept(c, cfg.url);
    return { ...(await forget(c, cfg.url)), ...(concept ? { concept } : {}) };
  },
});
