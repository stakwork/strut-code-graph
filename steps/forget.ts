import { z, defineStep } from "strut";
import { asCtx, forget } from "./_graph.js";
import { forgetConcept } from "./_document.js";
import { forgetFeatures } from "./_features.js";

export default defineStep({
  type: "stadeum/code-graph/forget",
  description:
    "The `forget` workflow's step: take one repository's index out of the graph, every node of its code and how far its index had come. " +
    "For a repository that left the box, its Concept, its feature Concepts and its `CodeChange` records go too, except a Concept someone edited. " +
    "For one whose index was only turned off, its Concept, features and changes stay.",
  effect: "write",
  input: z.object({ url: z.string().describe("The repository's url") }),
  output: z.object({
    url: z.string(),
    removed: z.number(),
    concept: z.string().optional().describe("The repository's Concept, deleted with it"),
    features: z.array(z.string()).optional().describe("Its feature Concepts, deleted with it"),
    kept: z.array(z.string()).optional().describe("Its feature Concepts someone edited: they stay"),
    changes: z.number().optional().describe("How many of its `CodeChange` records were deleted"),
  }),
  async run(cfg, ctx) {
    const c = asCtx(ctx);
    // First, while its CodeIndex still says which Concepts are its own and how they were written.
    const gone = await forgetFeatures(c, cfg.url);
    const concept = await forgetConcept(c, cfg.url);
    return {
      ...(await forget(c, cfg.url)),
      ...(concept ? { concept } : {}),
      ...(gone.features.length ? { features: gone.features } : {}),
      ...(gone.kept.length ? { kept: gone.kept } : {}),
      ...(gone.changes ? { changes: gone.changes } : {}),
    };
  },
});
