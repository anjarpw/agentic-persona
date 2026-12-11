import { existsSync } from "node:fs";
import { NativeRunner } from "../../implementation/native.js";
import { OllamaModel } from "../../implementation/ollama.js";
import { logging } from "../../framework/logging.js";
import { createWeatherConfig, equipmentsToBring, initialWeatherState, isComplete } from "./config.js";

// Usage: npx tsx src/sample/weather/index.ts ["your request"]
// Settings come from the environment or from .env in the current folder; see .env.sample.
if (existsSync(".env")) {
    process.loadEnvFile()
}
const modelName = process.env["OLLAMA_MODEL"] || "qwen3.5:2b"
const baseUrl = process.env["OLLAMA_BASE_URL"] || undefined

const isoDay = (daysFromToday: number) =>
    new Date(Date.now() + daysFromToday * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)

const query = process.argv[2]
    ?? `Report the weather from ${isoDay(1)} to ${isoDay(3)}, and tell me what to bring.`
const model = logging(new OllamaModel(modelName, baseUrl))
const runner = new NativeRunner(createWeatherConfig(model))

console.log(`Model: ${modelName}\nRequest: ${query}\n`)

let { state, reply } = await runner.run({
    personaName: "weather_reporter",
    initialState: initialWeatherState,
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
console.log("\nReports:")
for (const [day, report] of Object.entries(state.reportByDay).sort()) {
    console.log(`  ${day}: ${report}`)
}
console.log(`\nEquipment to bring: ${equipmentsToBring(state).join(", ") || "none"}`)
console.log(`Equipment list confirmed: ${state.equipmentConfirmed ? "yes" : "no"}`)
console.log(`\nLLM calls: ${model.usage.calls}, ~${model.usage.tokens} input tokens in total, ~${model.usage.largest} in the largest call`)
