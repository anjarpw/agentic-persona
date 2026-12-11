/**
 * Public library entry point for Agentic Persona.
 * Everything a consumer needs is re-exported from here; samples are not part of the API.
 */

// Core model: tools, personas, messages and runner configuration
export type {
  AssistantMessage,
  FlowControl,
  LLModelWrapper,
  LoopConclusion,
  Message,
  MessageBase,
  Persona,
  Role,
  RunnerConfig,
  SystemMessage,
  Tool,
  ToolCall,
  ToolMessage,
  ToolOutcome,
  ToolResult,
  ToolReturn,
  UserMessage,
} from "./framework/model.js";

// Runner base class and helpers
export { BaseRunner, SWITCH_PERSONA, generateTool } from "./framework/runner.js";
export type { FollowUpArgs, RunnerArgs, RunnerResult } from "./framework/runner.js";

export { generateUUID, toDict } from "./framework/helper.js";

export { logging } from "./framework/logging.js";
export type { Usage } from "./framework/logging.js";

// Implementations
export { NativeRunner } from "./implementation/native.js";
export type { NativeRunnerState } from "./implementation/native.js";
export { OllamaModel } from "./implementation/ollama.js";
