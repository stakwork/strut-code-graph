import { z, defineStep } from "strut";
import { asCtx } from "./_graph.js";
import { documents } from "./_document.js";

export default defineStep({
  type: "stadeum/code-graph/documents",
  description:
    "The `document` workflow's last step: write each answer, `{ description, docs }`, as its repository's Concept, `owner/repo`. `asked` is `sources`' own, and `answers` what each call answered, in the same order. " +
    "A Concept is made the first time and changed in place after that, so its history stays; then it is put under `Codebase` and the Concept of each workspace that includes the repository. " +
    "The repository's `CodeIndex` keeps what it was written from and a hash of its text, so it is written again only when its sources change, and never over someone's edit. " +
    "`unchanged`, `edited` and `skipped` are `sources`' own, said in the answer.",
  effect: "write",
  input: z.object({
    asked: z.array(z.object({ url: z.string(), name: z.string(), head: z.string(), inputs: z.string() })).describe("`sources`' `asked`"),
    answers: z.array(z.any()).describe("What each call answered, in `asked`'s order"),
    unchanged: z.array(z.string()).optional().describe("`sources`' `unchanged`, to say in the answer"),
    edited: z.array(z.string()).optional().describe("`sources`' `edited`, to say in the answer"),
    skipped: z.array(z.object({ url: z.string(), why: z.string() })).optional().describe("`sources`' `skipped`, to say in the answer"),
  }),
  output: z.object({
    written: z.array(z.string()),
    unchanged: z.array(z.string()),
    edited: z.array(z.string()),
    skipped: z.array(z.object({ url: z.string(), why: z.string() })),
    failed: z.array(z.object({ url: z.string(), why: z.string() })),
    cost: z.number(),
  }),
  async run(cfg, ctx) {
    const out = await documents(asCtx(ctx), cfg);
    return { written: out.written, unchanged: cfg.unchanged ?? [], edited: [...(cfg.edited ?? []), ...out.edited], skipped: cfg.skipped ?? [], failed: out.failed, cost: out.cost };
  },
});
