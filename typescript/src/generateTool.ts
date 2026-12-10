import type { z } from "zod";
import type { Tool } from "./model.js";

// Builds a Tool, typing the params of `run` from the zod schema.
export function generateTool<TState, TSchema extends z.ZodTypeAny>(
  name: string,
  description: string,
  schema: TSchema,
  run: (params: z.infer<TSchema>, state: TState) => Promise<TState>,
): Tool<TState, TSchema> {
  return { name, description, schema, run };
}
