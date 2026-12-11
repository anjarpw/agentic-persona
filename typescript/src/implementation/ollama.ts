import { z } from "zod";
import { generateUUID } from "../framework/helper.js";
import type { AssistantMessage, LLModelWrapper, Message, Tool } from "../framework/model.js";

type OllamaToolCall = { id?: string; function: { name: string; arguments: unknown } }

type OllamaMessage =
    | { role: "system" | "user"; content: string }
    | { role: "assistant"; content: string; tool_calls?: OllamaToolCall[] }
    | { role: "tool"; content: string; tool_name: string; tool_call_id: string }

function toOllamaMessage(message: Message): OllamaMessage {
    switch (message.role) {
        case "assistant":
            return {
                role: "assistant",
                content: message.content,
                tool_calls: message.toolCalls.map(c => ({ id: c.id, function: { name: c.name, arguments: c.args } })),
            }
        case "tool":
            return {
                role: "tool",
                content: JSON.stringify(message.toolResult.result),
                tool_name: message.toolResult.name,
                tool_call_id: message.toolResult.toolCallId,
            }
        default:
            return { role: message.role, content: message.content }
    }
}

// A model served by a local Ollama, through its /api/chat endpoint.
export class OllamaModel implements LLModelWrapper {
    constructor(
        private readonly model: string,
        private readonly baseUrl = "http://localhost:11434",
    ) {}

    async invoke<T>(messages: Message[], tools: Tool<T>[]): Promise<AssistantMessage> {
        const response = await fetch(`${this.baseUrl}/api/chat`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
                model: this.model,
                messages: messages.map(toOllamaMessage),
                tools: tools.map(t => ({
                    type: "function",
                    function: { name: t.name, description: t.description, parameters: z.toJSONSchema(t.schema) },
                })),
                stream: false,
                think: false,
                // Ollama's default context can be too small for the history of a long run.
                options: { num_ctx: 8192, temperature: 0 },
            }),
        })
        if (!response.ok) {
            throw new Error(`Ollama answered ${response.status}: ${await response.text()}`)
        }
        const { message } = await response.json() as { message: { content?: string; tool_calls?: OllamaToolCall[] } }
        return {
            role: "assistant",
            content: message.content ?? "",
            toolCalls: (message.tool_calls ?? []).map(c => ({
                id: generateUUID(),
                name: c.function.name,
                args: c.function.arguments,
                role: "assistant",
            })),
            id: generateUUID(),
            persona: "", // the runner stamps persona and loop
            loop: 0,
        }
    }
}
