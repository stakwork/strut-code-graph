import { z, defineStep } from "strut";
import { asCtx } from "./_graph.js";
import { descriptions } from "./_describe.js";

export default defineStep({
  type: "stadeum/code-graph/descriptions",
  description:
    "The `describe` workflow's last step: write the model's answers onto the index's nodes. `asked` is `prompts`' own, and `answers` what each call answered, in the same order: " +
    "`{ descriptions: [{ n, description }] }`. Each node gets its description, and the hash of the code it was written for, so it is not asked about again until that changes. " +
    "A call that failed is counted and what it asked about waits for a later run. " +
    "With `url` and `commit`, the repository's `CodeIndex` says what the run cost and, once no file is `left`, that its descriptions are of that commit.",
  effect: "write",
  input: z.object({
    asked: z.array(z.array(z.object({ n: z.number(), ref: z.string(), hash: z.string(), file: z.literal(true).optional() }))).describe("`prompts`' `asked`"),
    answers: z.array(z.any()).describe("What each call answered, in `asked`'s order"),
    files: z.number().optional().describe("`prompts`' `files`, to say in the answer"),
    left: z.number().optional().describe("`prompts`' `left`, to say in the answer"),
    url: z.string().optional().describe("`prompts`' `url`: the repository described"),
    commit: z.string().optional().describe("`prompts`' `commit`: the commit its text was read at"),
  }),
  output: z.object({
    files: z.number().optional(),
    left: z.number().optional(),
    calls: z.number(),
    failed: z.number(),
    described: z.number(),
    cost: z.number(),
  }),
  async run(cfg, ctx) {
    const written = await descriptions(asCtx(ctx), cfg);
    return { ...(cfg.files === undefined ? {} : { files: cfg.files }), ...(cfg.left === undefined ? {} : { left: cfg.left }), ...written };
  },
});
