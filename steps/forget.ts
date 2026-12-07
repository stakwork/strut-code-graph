import { z, defineStep } from "strut";
import { asCtx, forget } from "./_graph.js";

export default defineStep({
  type: "stadeum/code-graph/forget",
  description: "The `forget` workflow's step: take one repository's index out of the graph, every node of its code and how far its index had come. For a repository that left the box.",
  effect: "write",
  input: z.object({ url: z.string().describe("The repository's url") }),
  output: z.object({ url: z.string(), removed: z.number() }),
  async run(cfg, ctx) {
    return forget(asCtx(ctx), cfg.url);
  },
});
