import { z } from "zod";
import type { LLModelWrapper, Message } from "../framework/model.js";

// The text the model reads for one message, as ollama.ts sends it.
function messageText(message: Message): string {
    switch (message.role) {
        case "assistant":
            return [message.content, ...message.toolCalls.map(c => `${c.name} ${JSON.stringify(c.args)}`)].join(" ")
        case "tool":
            return JSON.stringify(message.toolResult.result)
        default:
            return message.content
    }
}

// Words are runs of non-space characters. Tokens are estimated at 4 characters each,
// which holds up better than the word count for JSON.
function sizeOf(texts: string[]) {
    const text = texts.join(" ")
    return { words: text.split(/\s+/).filter(Boolean).length, tokens: Math.ceil(text.length / 4) }
}

// Estimated input over the whole run.
export type Usage = { calls: number; tokens: number; largest: number }

// Prints each loop as the run goes: who is acting, what the model calls or says, and what came of it.
// A call's result is only known once the model is invoked again, so beforeLoop is called at that
// point, for a sample to print what else came of the previous loop.
export function logging(model: LLModelWrapper, beforeLoop: () => void = () => {}): LLModelWrapper & { usage: Usage } {
    const printed = new Set<string>()
    const usage: Usage = { calls: 0, tokens: 0, largest: 0 }
    return {
        usage,
        async invoke(messages, tools) {
            for (const m of messages) {
                if (m.role === "tool" && !printed.has(m.id)) {
                    printed.add(m.id)
                    console.log(`  <- ${m.toolResult.name} ${JSON.stringify(m.toolResult.result)}`)
                }
            }
            beforeLoop()
            // The first message is the system prompt of the active persona.
            console.log(`\n[loop ${messages[0]?.loop}] ${messages[0]?.persona}`)
            // The tool definitions are sent with every call, so they take up context too.
            const toolTexts = tools.map(t => JSON.stringify(
                { name: t.name, description: t.description, parameters: z.toJSONSchema(t.schema) },
            ))
            const inMessages = sizeOf(messages.map(messageText))
            const inTools = sizeOf(toolTexts)
            const words = inMessages.words + inTools.words
            const tokens = inMessages.tokens + inTools.tokens
            usage.calls += 1
            usage.tokens += tokens
            usage.largest = Math.max(usage.largest, tokens)
            console.log(`  sent: ${messages.length} messages + ${tools.length} tools, ${words} words, ~${tokens} tokens`
                + ` (tools ~${inTools.tokens})`)
            const reply = await model.invoke(messages, tools)
            if (reply.content) {
                console.log(`  says: ${reply.content}`)
            }
            for (const call of reply.toolCalls) {
                console.log(`  -> ${call.name} ${JSON.stringify(call.args)}`)
            }
            return reply
        },
    }
}
