import { z, defineStep } from "strut";
import { asCtx, settings } from "./_graph.js";
import { estimate } from "./_describe.js";
import { withConcepts } from "./_document.js";
import { status } from "./_status.js";

export default defineStep({
  type: "stadeum/code-graph/settings",
  description:
    "Turn one repository's Concept, its code index, its descriptions or its features on or off. Each is off until a person turns it on. Its Concept turned on, the scheduled `document` writes it, " +
    "`owner/repo`, from its README, AGENTS.md and manifests, which spends on a model, and keeps it up as they change; turned off, it is no longer written and stays as it is. " +
    "Its index turned on, the next `check` indexes the repository; " +
    "turned off, the next `check` takes it out of the graph, descriptions and all. Its descriptions turned on, the scheduled `describe` writes them, which spends on a model, " +
    "and keeps them up as its code changes. A repository that is not indexed cannot be described. " +
    "Its features turned on, the scheduled `features` lists them, a Concept for each under its own Concept, and sorts each merged pull request and commit into them, which spends on a model; " +
    "they need its index, turn its Concept on with them, and go off with its index; turned off, they are no longer kept and stay as they are. Answers the repository's index as `indexes` does.",
  effect: "write",
  input: z.object({
    repository: z.string().describe("The repository's url, as its Repository node holds it"),
    document: z.boolean().optional().describe("Write and keep a Concept of its own"),
    index: z.boolean().optional().describe("Index its code"),
    describe: z.boolean().optional().describe("Describe its code as it changes"),
    features: z.boolean().optional().describe("Map its features as its pull requests merge: needs its index, and turns its Concept on"),
  }),
  output: status,
  async run(cfg, ctx) {
    const c = asCtx(ctx);
    const [s] = await withConcepts(c, [await settings(c, cfg)]);
    return { ...s!, ...(s!.files === undefined ? {} : { estimate: estimate(s!.files) }) };
  },
});
