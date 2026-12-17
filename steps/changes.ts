import { z, defineStep } from "strut";
import { asCtx } from "./_graph.js";
import { changes } from "./_features.js";
import { API } from "./_github.js";

const change = z.object({
  kind: z.enum(["pull_request", "commit"]),
  id: z.string(),
  number: z.number().optional(),
  sha: z.string().optional(),
  title: z.string(),
  url: z.string(),
  at: z.string(),
  head: z.string().optional(),
  after: z.object({ at: z.string(), id: z.string() }).optional(),
});

export default defineStep({
  type: "stadeum/code-graph/changes",
  description:
    "The `feature-sweep` workflow's first step: a repository's changes since its sweep last read, from GitHub as the run's person (strut's token for its host), oldest first: " +
    "its merged pull requests, read newest-updated first and stopping at the last one read, and the commits made straight to its default branch. " +
    "At most `max_changes`: the rest wait for the next run, counted as `changes_left`. Each change says the head it was listed at and the change before it. " +
    "With none, the head is recorded as swept, and the schedule passes the repository by until it moves. A repository on another host is passed by.",
  effect: "write",
  input: z.object({
    url: z.string().describe("The repository's url, as its Repository node holds it"),
    api: z.string().optional().describe(`GitHub's REST API address (default ${API}). The run's token is sent to that one only: another address is read with none`),
    max_changes: z.number().int().positive().optional().describe("The most changes one run reads (default 50)"),
  }),
  output: z.object({
    url: z.string(),
    changes: z.array(change),
    total: z.number(),
    left: z.number(),
    why: z.string().optional(),
  }),
  async run(cfg, ctx) {
    return changes(asCtx(ctx), cfg);
  },
});
