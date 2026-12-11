import type { MeasureMemoryMode } from "node:vm";
import { z } from "zod";

export interface Tool<TState, TSchema extends z.ZodTypeAny = z.ZodTypeAny> {
  name: string;
  description: string;
  schema: TSchema; // validates the parameters
  // Reducer: validated parameters + previous state in, complete new state out,
  // with optional output for the model.
  run(params: z.infer<TSchema>, state: TState): Promise<ToolReturn<TState>>;
}

// output is what the tool found or produced; leave it out when success says enough.
// It has to be something the model wrapper can turn into text, such as JSON.
export type ToolReturn<TState> = { state: TState; output?: unknown };

export interface Persona<TState> {
  name: string;
  // Shown to other personas, written as "switch to me if you want X".
  shortDescription(state: TState): Promise<string>
  // Full prompt while this persona is active; built from the current state.
  longDescription(state: TState): Promise<string>
  tools: Tool<TState>[]; // tools allowed while this persona is active
  // Optional helper, called from updateHistory. Not a step of the loop.
  concludeLoop?(input: {
    state: TState;
    toolResults: readonly ToolResult[];
  }): LoopConclusion;
}


export type Role = "system" | "user" | "assistant" | "tool";

export type ToolCall = { id: string; name: string; args: unknown; role: Role };
export type ToolOutcome =
  | { status: "success"; output?: unknown }
  | { status: "failed"; error: string };

export type ToolResult = {
  toolCallId: string;
  result: ToolOutcome;
  name: string;
  args: unknown;
};

export type MessageBase = {
  id: string;          // unique per message
  persona: string;     // name of the persona that produced it
  loop: number;        // loop that produced it
};

export type Message = AssistantMessage | ToolMessage | UserMessage | SystemMessage
// content is the reply in words, "" when the model only calls tools.
export type AssistantMessage = MessageBase & { role: "assistant"; content: string; toolCalls: ToolCall[] }
export type ToolMessage = MessageBase & { role: "tool"; toolResult: ToolResult }
export type UserMessage = MessageBase & { role: "user"; content: string }
export type SystemMessage = MessageBase & { role: "system"; content: string }
// Persona feedback on a finished loop; either comment may be absent.
export type LoopConclusion = {
  toolCallsComment?: string;     // were the tool calls proper?
  stateChangesComment?: string;  // are the state changes valid, and what remains?
}

// Framework level: one set for all personas, each function receives the
// current persona so the developer can branch on it.
export interface FlowControl<TState> {
  // 1. Build the messages sent to the LLM. Does not touch the history.
  composeMessages(input: {
    firstUserQuery: UserMessage,
    history: readonly Readonly<Message>[];
    persona: Readonly<Persona<TState>>;
    state: Readonly<TState>;
    currentLoop: number
  }): Promise<Message[]>;

  // 2. Guardrail: modify, filter out or block tool calls (human in the loop).
  //    Returns the final tool calls to run. A call is blocked when its id is not returned.
  guardrail(input: {
    toolCalls: readonly Readonly<ToolCall>[];
    persona: Readonly<Persona<TState>>;
    state: Readonly<TState>;
  }): Promise<ToolCall[]>;

  // 3. Last function: returns the new history, which replaces the old one.
  //    It may call composedPersona.concludeLoop(...) for optional feedback.
  updateHistory(input: {
    history: readonly Readonly<Message>[];      // untouched since the start of the loop
    llmMessages: readonly Readonly<Message>[];  // what was sent to the LLM
    generatedMessagesForThisSingleLoop: readonly Readonly<Message>[]; // this loop: assistant message with the final
                                      // and the blocked tool calls, then one result for each
    composedPersona: Readonly<Persona<TState>>; // persona used to compose this loop
    currentPersona: Readonly<Persona<TState>>;  // may have been changed by a tool
    state: Readonly<TState>;          // after the tools have run
  }): Message[];
};

export type RunnerConfig<T> = Readonly<{
    // Asked only about replies with tool calls; a reply without any always ends the run.
    isTerminatingCondition(reply: ToolCall[], currentState: T): boolean;
    flowControl: FlowControl<T>
    personas: Persona<T>[]
    llModelsByPersona: Record<string, LLModelWrapper>
}>

export interface LLModelWrapper {
    invoke<T>(messages: readonly Readonly<Message>[], tools: readonly Readonly<Tool<T>>[]): Promise<AssistantMessage>
}

