import { existsSync } from "node:fs";
import { NativeRunner } from "../../implementation/native.js";
import { OllamaModel } from "../../implementation/ollama.js";
import { logging } from "../../framework/logging.js";
import { createMartConfig, isComplete } from "./config.js";
import { CashierActivityLog, generateDefaultMartState } from "./mart.js";

// Usage: npx tsx src/sample/mart/index.ts ["the customer's order"]
// Settings come from the environment or from .env in the current folder; see .env.sample.
if (existsSync(".env")) {
    process.loadEnvFile()
}
const modelName = process.env["OLLAMA_MODEL"] || "qwen3.5:2b"
const baseUrl = process.env["OLLAMA_BASE_URL"] || undefined

const log = new CashierActivityLog()

type Activity = ReturnType<CashierActivityLog["getLog"]>[number]

function describeActivity({ name, argument }: Activity): string {
    const details = Object.entries(argument).map(([key, value]) => `${key}=${value}`).join(", ")
    return details ? `${name} (${details})` : name
}

// Prints the activity log entries added since the last call.
let activitiesPrinted = 0
function printNewActivity() {
    for (const activity of log.getLog().slice(activitiesPrinted)) {
        console.log(`  log: ${describeActivity(activity)}`)
    }
    activitiesPrinted = log.getLog().length
}

const query = process.argv[2]
    ?? "I would like one iced latte with oat milk and vanilla syrup, one beef curry rice with a spoon, and two mineral waters."

// The log entries of a loop are printed along with the results of its calls.
const model = logging(new OllamaModel(modelName, baseUrl), printNewActivity)
const runner = new NativeRunner(createMartConfig(model, log))

console.log(`Model: ${modelName}\nOrder: ${query}`)

// The activity log is printed even if the run fails, e.g. by reaching the maximum number of loops.
try {
    let { state, reply } = await runner.run({
        personaName: "cashier",
        initialState: generateDefaultMartState(),
        firstUserQuery: query,
        maxLoop: 30,
    })

    // Small models often answer before the work is finished, so remind them a few times.
    for (let reminder = 1; reminder <= 3 && !isComplete(state); reminder++) {
        console.log(`\n(not finished, reminder ${reminder})`)
        ;({ state, reply } = await runner.followUp({
            userQuery: "The work is not finished. Do the next step in your instructions by calling the tool.",
            maxLoop: 30,
        }))
    }
    printNewActivity()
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
        for (const [step, done] of Object.entries(line.todoChecklists)) {
            console.log(`      [${done ? "x" : " "}] ${step}`)
        }
    }
    if (state.basket.length === 0) {
        console.log("  empty")
    }
    console.log(`\nAll items scanned: ${state.allItemsScanned ? "yes" : "no"}`)
    console.log(`Paid: ${state.paymentCompleted ? "yes" : "no"}`)
} finally {
    printNewActivity()
    console.log(`\nLLM calls: ${model.usage.calls}, ~${model.usage.tokens} input tokens in total, ~${model.usage.largest} in the largest call`)
    console.log("\nCashier activity log:")
    log.getLog().forEach((activity, i) => console.log(`  ${i + 1}. ${describeActivity(activity)}`))
    if (log.getLog().length === 0) {
        console.log("  empty")
    }
}
