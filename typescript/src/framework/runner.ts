import { z } from "zod";
import type { Message, Persona, RunnerConfig, Tool, ToolReturn } from "./model.js";

// Reserved name of the built-in tool through which the model changes persona.
export const SWITCH_PERSONA = "switch_persona";

// Builds a Tool, typing the params of `run` from the zod schema.
export function generateTool<TState, TSchema extends z.ZodTypeAny>(
  name: string,
  description: string,
  schema: TSchema,
  run: (params: z.infer<TSchema>, state: TState) => Promise<ToolReturn<TState>>,
): Tool<TState, TSchema> {
  return { name, description, schema, run };
}

// Builds the switch tool, listing each target's shortDescription so the model can choose.
async function generateSwitchPersonaTool<TState>(
  targets: Persona<TState>[],
  state: TState,
  onSwitch: (target: Persona<TState>) => void,
): Promise<Tool<TState>> {
  const lines = await Promise.all(
    targets.map(async p => `- ${p.name}: ${await p.shortDescription(state)}`),
  );
  const schema = z.object({ persona: z.enum(targets.map(p => p.name)) });

  return generateTool(
    SWITCH_PERSONA,
    `Switch to another persona:\n${lines.join("\n")}`,
    schema,
    async (params, state: TState) => {
      onSwitch(targets.find(p => p.name === params.persona)!);
      return { state };
    },
  );
}

export type RunnerArgs<T> = {
    personaName: string
    initialState: T
    firstUserQuery: string
    maxLoop: number
}

export type FollowUpArgs = {
    userQuery: string
    maxLoop: number // loops allowed for this message
}

export type RunnerResult<T> = {
    state: T
    reply: string // text of the last reply, "" when it only called tools
}

export abstract class BaseRunner<T> {


  constructor(protected readonly runnerConfig: RunnerConfig<T>) {
    validateConfig(this.runnerConfig)
  }

  protected getPersona(personaName: string): Persona<T> | undefined  {
    return this.runnerConfig.personas.find(x => x.name == personaName)
  }

  // The persona's own tools, plus the switch tool when there is another persona to switch to.
  protected async getAvailableTools(
    persona: Persona<T>,
    state: T,
    onSwitch: (target: Persona<T>) => void,
  ): Promise<Tool<T>[]> {
    const targets = this.runnerConfig.personas.filter(x => x.name != persona.name)
    if(targets.length == 0){
      return persona.tools
    }
    return [...persona.tools, await generateSwitchPersonaTool(targets, state, onSwitch)]
  }

  // Starts a new conversation.
  abstract run(args: RunnerArgs<T>): Promise<RunnerResult<T>>

  // Continues the conversation, keeping its history, state and active persona.
  abstract followUp(args: FollowUpArgs): Promise<RunnerResult<T>>
}

function validateConfig<T>(cfg: RunnerConfig<T>) {
  cfg.personas.forEach(p => {
    if(!cfg.llModelsByPersona[p.name]){
      throw new Error(`The '${p.name}' is not assigned to any LLModel`)
    }
    if(p.tools.some(t => t.name == SWITCH_PERSONA)){
      throw new Error(`The '${p.name}' has a tool named '${SWITCH_PERSONA}', which is reserved`)
    }
  })
}

