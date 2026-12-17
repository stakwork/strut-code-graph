import { z, defineStep } from "strut";
import { asCtx, settings } from "./_graph.js";
import { estimate } from "./_describe.js";
import { withConcepts } from "./_document.js";
import { status } from "./_status.js";

export default defineStep({
  type: "stadeum/code-graph/settings",
  description:
    "Turn one repository's Concept, its code index, or its descriptions on or off. Each is off until a person turns it on. Its Concept turned on, the scheduled `document` writes it, " +
    "`owner/repo`, from its README, AGENTS.md and manifests, which spends on a model, and keeps it up as they change; turned off, it is no longer written and stays as it is. " +
    "Its index turned on, the next `check` indexes the repository; " +
    "turned off, the next `check` takes it out of the graph, descriptions and all. Its descriptions turned on, the scheduled `describe` writes them, which spends on a model, " +
    "and keeps them up as its code changes. A repository that is not indexed cannot be described. Answers the repository's index as `indexes` does.",
  effect: "write",
  input: z.object({
    repository: z.string().describe("The repository's url, as its Repository node holds it"),
    document: z.boolean().optional().describe("Write and keep a Concept of its own"),
    index: z.boolean().optional().describe("Index its code"),
    describe: z.boolean().optional().describe("Describe its code as it changes"),
  }),
  output: status,
  async run(cfg, ctx) {
    const c = asCtx(ctx);
    const [s] = await withConcepts(c, [await settings(c, cfg)]);
    return { ...s!, ...(s!.files === undefined ? {} : { estimate: estimate(s!.files) }) };
  },
});
