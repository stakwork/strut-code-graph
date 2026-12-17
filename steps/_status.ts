import { z } from "strut";

/** One repository's code index, its Concept and its features, as `indexes` and `settings` answer them. */
export const status = z.object({
  url: z.string(),
  document: z.boolean().describe("It has a Concept of its own, `owner/repo`, written from its docs as they change: off unless a person turned it on"),
  documented: z.string().optional().describe("The commit its Concept's files were read at"),
  concept: z.string().optional().describe("Its Concept's name, once written"),
  edited: z.literal(true).optional().describe("Its Concept was edited by someone, or is someone else's: it is left as it is"),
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
  features: z.boolean().describe("Its features are mapped: a Concept for each under its own Concept, sorted from its merged pull requests and commits as they come: off unless a person turned it on"),
  feature_count: z.number().optional().describe("How many feature Concepts it has, once they are listed"),
  swept: z.string().optional().describe("The time of the newest change its features were sorted from"),
  changes_left: z.number().optional().describe("Changes found and not read yet: the next run reads them first"),
  features_spent: z.number().optional().describe("What mapping its features has cost so far, in dollars"),
});
