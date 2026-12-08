import { z, defineStep } from "strut";
import { asCtx } from "./_graph.js";
import { prompts } from "./_describe.js";

export default defineStep({
  type: "stadeum/code-graph/prompts",
  description:
    "The `describe` workflow's first step of its own: say what to ask the model about one repository's code: the one named, or with none named (a scheduled run) " +
    "the first whose descriptions a person turned on and that is not described at the commit its index is of. " +
    "A file, function, class, data type, endpoint or page is stale when it has no description, or its code changed since its description was written. " +
    "For up to `max_files` files with something stale in them, reads the file at the indexed commit (strut's git/checkout, as the person the run is) and writes one prompt for it: " +
    "`instructions`, the file's text with its lines numbered, and each stale thing by number. A long file is several prompts, cut at line ends, never cut off. " +
    "`asked` says, beside each prompt, which node each number is. `left` is how many files still wait for a later run.",
  effect: "write",
  input: z.object({
    url: z.string().optional().describe("The repository's url, as its Repository node holds it. None: the next one waiting for descriptions"),
    instructions: z.string().optional().describe("What the model is told a good description is: the `Code Descriptions` page's text"),
    max_files: z.number().int().positive().optional().describe("The most files to take in this run (default 100)"),
    max_chars: z.number().int().min(1000).optional().describe("The most of a file in one prompt, in characters (default 60,000)"),
  }),
  output: z.object({
    url: z.string().optional(),
    commit: z.string().optional(),
    prompts: z.array(z.string()),
    asked: z.array(z.array(z.object({ n: z.number(), ref: z.string(), hash: z.string(), file: z.literal(true).optional() }))),
    files: z.number(),
    left: z.number(),
    why: z.string().optional(),
    skipped: z.array(z.string()).optional(),
  }),
  async run(cfg, ctx) {
    return prompts(asCtx(ctx), cfg);
  },
});
