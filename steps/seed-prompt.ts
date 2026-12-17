import { z, defineStep } from "strut";
import { asCtx } from "./_graph.js";
import { listPrompt } from "./_features.js";

export default defineStep({
  type: "stadeum/code-graph/seed-prompt",
  description:
    "The `features` workflow's first step of its own: which repository this run maps, and whether it needs its first list of features, which an agent makes over a checkout of it. " +
    "The one named, or with none named (a scheduled run) the first by address whose features a person turned on, that is indexed and on GitHub, whose Concept (`owner/repo`) exists, " +
    "and whose head moved since its last sweep or that has changes left. None due: nothing is asked and nothing is swept. " +
    "A repository no sweep has read yet gets one prompt for that agent (`prompts`, and `asked` says which repository): how many features to aim for, by its size and a person's `feature_detail`, its Concept, and as a start what its index knows (its files with their descriptions, its endpoints and pages, cut to what fits and saying so). " +
    "`system` is what the agent is told: `instructions`, or a line of its own when there are none. " +
    "One listed already goes straight to the sweep (`sweep`).",
  effect: "read",
  input: z.object({
    url: z.string().optional().describe("The repository's url, as its Repository node holds it. None: the next one due"),
    instructions: z.string().optional().describe("What the agent is told about finding features: the `Finding Features` Concept's text"),
  }),
  output: z.object({
    url: z.string().optional(),
    system: z.string(),
    prompts: z.array(z.string()),
    asked: z.object({ url: z.string(), head: z.string().optional() }).optional(),
    sweep: z.array(z.string()),
    why: z.string().optional(),
  }),
  async run(cfg, ctx) {
    return listPrompt(asCtx(ctx), cfg);
  },
});
