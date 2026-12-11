import { existsSync } from "node:fs";
import type { LLModelWrapper } from "../../framework/model.js";
import { NativeRunner } from "../../implementation/native.js";
import { OllamaModel } from "../../implementation/ollama.js";
import { createMartConfig, isComplete } from "./config.js";
import { generateDefaultMartState } from "./mart.js";

// Usage: npx tsx src/sample/mart/index.ts ["the customer's order"]
// Settings come from the environment or from .env in the current folder; see .env.sample.
if (existsSync(".env")) {
    process.loadEnvFile()
}
const modelName = process.env["OLLAMA_MODEL"] || "qwen3.5:2b"
const baseUrl = process.env["OLLAMA_BASE_URL"] || undefined

// Prints each tool result and tool call as the run goes.
function logging(model: LLModelWrapper): LLModelWrapper {
    const printed = new Set<string>()
    return {
        async invoke(messages, tools) {
            for (const m of messages) {
                if (m.role === "tool" && !printed.has(m.id)) {
                    printed.add(m.id)
                    console.log(`  <- ${m.toolResult.name} ${JSON.stringify(m.toolResult.result)}`)
                }
            }
            const reply = await model.invoke(messages, tools)
            for (const call of reply.toolCalls) {
                console.log(`  -> ${call.name} ${JSON.stringify(call.args)}`)
            }
            return reply
        },
    }
}

const query = process.argv[2]
    ?? "I would like one iced latte with oat milk and vanilla syrup, one beef curry rice with a spoon, and two mineral waters."

const runner = new NativeRunner(createMartConfig(logging(new OllamaModel(modelName, baseUrl))))

console.log(`Model: ${modelName}\nOrder: ${query}\n`)

let { state, reply } = await runner.run({
    personaName: "cashier",
    initialState: generateDefaultMartState(),
    firstUserQuery: query,
    maxLoop: 30,
})

// Small models often answer before the work is finished, so remind them a few times.
for (let reminder = 1; reminder <= 3 && !isComplete(state); reminder++) {
    console.log(`  (not finished, reminder ${reminder})`)
    ;({ state, reply } = await runner.followUp({
        userQuery: "The work is not finished. Do the next step in your instructions by calling the tool.",
        maxLoop: 30,
    }))
}
if (!isComplete(state)) {
    console.log("\nThe model stopped before finishing; the result below is partial.")
}

if (reply) {
    console.log(`\n${reply}`)
}
console.log("\nBasket:")
for (const line of state.basket) {
    const options = Object.entries(line.selectedOptions).map(([name, value]) => `${name}=${value}`).join(", ")
    console.log(`  ${line.id}: ${line.quantity} x ${line.sku}${options ? ` (${options})` : ""}, ${line.status}`)
}
if (state.basket.length === 0) {
    console.log("  empty")
}
console.log(`\nAll items scanned: ${state.allItemsScanned ? "yes" : "no"}`)
console.log(`Paid: ${state.paymentCompleted ? "yes" : "no"}`)
