import { z } from "strut";

/** One repository's code index as `indexes` and `settings` answer it. */
export const status = z.object({
  url: z.string(),
  index: z.boolean().describe("Its code is indexed: off unless a person turned it on"),
  describe: z.boolean().describe("Its code is described as it changes: off unless a person turned it on"),
  commit: z.string().optional().describe("The commit its index is of"),
  at: z.string().optional().describe("When that pass ended"),
  nodes: z.number().optional(),
  links: z.number().optional(),
  failed: z.string().optional().describe("The commit a pass failed on, and `problem` why: tried again when the head moves"),
  problem: z.string().optional(),
  described: z.string().optional().describe("The commit its descriptions are of"),
  bytes: z.number().optional().describe("The size of the files indexed"),
  files: z.number().optional().describe("How many files the index holds"),
  estimate: z.number().optional().describe("What describing them all would cost, in dollars, at the default model: a cost for each file"),
  spent: z.number().optional().describe("What its descriptions have cost so far, in dollars"),
});
