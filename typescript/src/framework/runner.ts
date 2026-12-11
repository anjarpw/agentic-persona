import type { z } from "zod";
import type { Message, Persona, RunnerConfig, Tool } from "./model.js";

// Builds a Tool, typing the params of `run` from the zod schema.
export function generateTool<TState, TSchema extends z.ZodTypeAny>(
  name: string,
  description: string,
  schema: TSchema,
  run: (params: z.infer<TSchema>, state: TState) => Promise<TState>,
): Tool<TState, TSchema> {
  return { name, description, schema, run };
}

export abstract class BaseRunner<T> {


  constructor(protected readonly runnerConfig: RunnerConfig<T>) {
    validateConfig(this.runnerConfig)
  }

  protected getPersona(personaName: string): Persona<T> | undefined  {
    return this.runnerConfig.personas.find(x => x.name == personaName)
  }

  abstract run(personaName: string, initialState: T, firstUserQuery: string): Promise<T>
}

function validateConfig<T>(cfg: RunnerConfig<T>) {
  cfg.personas.forEach(p => {
    if(!cfg.llModelsByPersona[p.name]){
      throw new Error(`The '${p.name}' is not assigned to any LLModel`)
    }
  })
}

