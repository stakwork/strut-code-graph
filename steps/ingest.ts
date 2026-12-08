import { z, defineStep } from "strut";
import { asCtx, ingest } from "./_graph.js";

const changes = z.object({ created: z.number(), updated: z.number(), removed: z.number(), linked: z.number(), unlinked: z.number() });

export default defineStep({
  type: "stadeum/code-graph/ingest",
  description:
    "Bring the index of one repository's code up to its head: check the commit out (strut's git/checkout, as the person the run is), parse all of it with stakgraph, " +
    "and write only what differs from what the graph holds. A file, function, class, data type, endpoint, request, page or test is a node, by its path and name: " +
    "code that only moved keeps its node, one that changed is written again, one that is gone is deleted, and the links between them (what a file contains and imports, what calls what) follow. " +
    "No source text is written: a node says where its code is. Nothing to do when the index is at the head already, or when a person has not turned it on. " +
    "A repository with more than `max_repo_size` of files to parse is not parsed: that fails. " +
    "A pass that fails is answered as `problem` and recorded, not thrown, and is not tried again until the head moves.",
  effect: "write",
  input: z.object({
    url: z.string().describe("The repository's url, as its Repository node holds it"),
    exclude: z.array(z.string()).optional().describe("Globs of paths to leave out (default: node_modules, vendor, dist, .next, target)"),
    max_file_size: z.number().int().positive().optional().describe("The largest file to parse, in bytes (default 2,000,000)"),
    max_repo_size: z.number().int().positive().optional().describe("The most to parse in one repository, in bytes: its files not left out and under `max_file_size` (default 100,000,000)"),
    again: z.boolean().optional().describe("Run the pass even when the index is at the head already"),
  }),
  output: z.object({
    url: z.string(),
    commit: z.string().optional(),
    indexed: z.boolean(),
    why: z.string().optional(),
    problem: z.string().optional(),
    nodes: z.number().optional(),
    links: z.number().optional(),
    changes: changes.optional(),
    skipped: z.array(z.string()).optional(),
    seconds: z.number().optional(),
  }),
  async run(cfg, ctx) {
    return ingest(asCtx(ctx), cfg);
  },
});
