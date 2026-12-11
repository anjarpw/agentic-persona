# Agentic Persona

A small TypeScript framework for LLM agents that work under one *persona* at a time. Each persona brings its own instructions, tools and view of the conversation, so the model only reads the context the current job needs.

The code is in [`typescript/`](typescript). It includes two runnable samples, a weather report and a convenience-store order, that run against a local [Ollama](https://ollama.com).

## Conceptual

A long-running agent usually drags every instruction, tool and past message into one growing context. That costs tokens, and small models lose track of what to do next. Here the agent wears one persona at a time, such as `cashier`, `barista` or `kitchen`. The persona decides what the model is told, which tools it may call and which part of the history it sees.

Whether a persona is a subagent or a mindset that one agent switches into is your choice. The framework supports both:

- **Subagents.** Give each persona its own model through `llModelsByPersona`, for example a small model to scan items and a larger one to write text.
- **One agent changing its mindset.** Give every persona the same model. Only the instructions, the tools and the visible history change.

Either way, the personas share two things: the **state**, plain data that you define and that the tools change, and the **message history**, where every message records its persona and loop.

One loop works like this:

1. `composeMessages` builds what the model sees from the first user query, the history, the active persona and the state. The stored history is not touched.
2. The model replies with text, tool calls, or both.
3. `guardrail` receives the proposed tool calls and returns the ones to run. It can change them, drop them, or wait for a human.
4. The tools run. Each one takes the state and returns the new state, plus optional output for the model.
5. `updateHistory` returns the new history, which replaces the old one.

To change persona, the model calls the built-in `switch_persona` tool. Its description lists the other personas with their `shortDescription`, so the model can pick who should continue.

The run ends when the model replies without tool calls, or when `isTerminatingCondition` returns true after the tools of a reply have run. It fails with an error after `maxLoop` loops.

## Sample of Use

The snippets below come from [`typescript/src/sample`](typescript/src/sample). Each sample has its own README with run instructions and a sample log: [weather](typescript/src/sample/weather/README.md) and [mart](typescript/src/sample/mart/README.md).

### State-aware skillset instruction

A persona's instructions are a function of the state. The weather reporter below tells the model which days still lack a report, whether the equipment list is confirmed, and what to do next. The model then focuses on what remains and does not repeat finished work.

**`typescript/src/sample/weather/config.ts`**

```ts
const weatherReporter: Persona<WeatherReportState> = {
    name: "weather_reporter",
    shortDescription: async () => "switch to me if you want the days to be reported on the weather",
    longDescription: async state => [
        "You are a weather reporter. Write a short report for every day in the range,",
        "based on get_weather. Set the range first if it is not set.",
        `Range: ${describeRange(state)}`,
        `Days without a report: ${state.range ? listOrNone(daysWithoutReport(state)) : "unknown"}`,
        `Equipment list confirmed: ${state.equipmentConfirmed ? "yes" : "no, the equipment planner does that"}`,
        ONLY_TOOLS,
        `Next step: ${nextStep(state, "weather_reporter")}`,
    ].join("\n"),
    tools: [setRange, getWeatherTool, writeReport],
}
```

A persona can also review a finished loop with the optional `concludeLoop`. It returns up to two comments, `toolCallsComment` on the tool calls and `stateChangesComment` on the state changes. It is a helper, not a step of the loop: your `updateHistory` decides whether to call it and whether to keep its comment. In the mart sample, the kitchen says when it has nothing left to prepare:

**`typescript/src/sample/mart/config.ts`**

```ts
concludeLoop: ({ state }): LoopConclusion => {
    if (unreadyLines(state, "food").length > 0) {
        return {}
    }
    return { stateChangesComment: "No food left to prepare. Switch to another role." }
},
```

and `updateHistory` appends that comment to the history as a user message, so the next loop reads it:

**`typescript/src/sample/mart/config.ts`**

```ts
updateHistory: ({ history, generatedMessagesForThisSingleLoop, composedPersona, currentPersona, state }) => {
    const messages = [...history, ...generatedMessagesForThisSingleLoop]
    const toolResults = generatedMessagesForThisSingleLoop.flatMap(m => m.role === "tool" ? [m.toolResult] : [])
    const last = generatedMessagesForThisSingleLoop.at(-1)
    // A persona that has already switched away needs no comment, and one that only talked has ended the run.
    if (!last || toolResults.length === 0 || currentPersona.name !== composedPersona.name) {
        return messages
    }
    const comment = composedPersona.concludeLoop?.({ state, toolResults }).stateChangesComment
    return comment
        ? [...messages, { role: "user", content: comment, id: generateUUID(), persona: last.persona, loop: last.loop }]
        : messages
},
```

### Loop and persona on every message

Every message carries the `persona` that produced it and the `loop` it came from, next to a unique `id`. The runner stamps them on the messages it creates. The first user query is loop 0, and loop numbers keep counting across follow-ups.

**`typescript/src/framework/model.ts`**

```ts
export type MessageBase = {
  id: string;          // unique per message
  persona: string;     // name of the persona that produced it
  loop: number;        // loop that produced it
};

export type Message = AssistantMessage | ToolMessage | UserMessage | SystemMessage
// content is the reply in words, "" when the model only calls tools.
export type AssistantMessage = MessageBase & { role: "assistant"; content: string; toolCalls: ToolCall[] }
export type ToolMessage = MessageBase & { role: "tool"; toolResult: ToolResult }
```

A tool message holds a `ToolResult` with the id, name and arguments of the call it answers, and a `status` of `success` or `failed`. These fields are what let you filter or trim the history per persona and loop, as in the next section.

### Workflow overrides: compose the messages, rewrite the history

You write three functions that control the workflow. Two examples from the samples:

`composeMessages` decides what the model sees. The mart sample sends the active persona's instructions, the first query, and only the history that belongs to this persona or happened in the previous loop. Older work of other personas stays out of the context.

**`typescript/src/sample/mart/config.ts`**

```ts
composeMessages: async ({ firstUserQuery, history, persona, state, currentLoop }) => {
    const system: SystemMessage = {
        role: "system",
        content: await persona.longDescription(state),
        id: generateUUID(),
        persona: persona.name,
        loop: currentLoop,
    }
    // ...
    return [system, firstUserQuery, ...history.filter(h => h.persona == persona.name || h.loop > currentLoop - 2)]
},
```

`updateHistory` returns the history for the next loop, and what it returns replaces the old one. The weather sample overwrites the history when the persona changed during the loop, so the next persona starts from the hand-over only:

**`typescript/src/sample/weather/config.ts`**

```ts
updateHistory: ({ history, generatedMessagesForThisSingleLoop, composedPersona, currentPersona }) => {
    if(currentPersona != composedPersona){
        return [...generatedMessagesForThisSingleLoop]
    }
    return [...history, ...generatedMessagesForThisSingleLoop]
}
```

## Use as a Library

The package is not published to npm, so install it from your clone. In your own project, which has to use ES modules (`"type": "module"`):

```sh
npm install /path/to/agentic-persona/typescript zod@^4
```

Run `npm install` in `typescript/` first, which also builds `dist/`, and run `npm run build` there again after you change the framework.

Import everything from the package root:

```ts
import { NativeRunner, OllamaModel, generateTool, logging } from "agentic-persona";
import type { Persona, RunnerConfig, FlowControl, Message } from "agentic-persona";
```

| Export | What it is |
|---|---|
| `NativeRunner`, `BaseRunner` | The runner that drives the loop, and the base class for your own. |
| `OllamaModel`, `logging` | A model wrapper for Ollama, and a wrapper that prints each loop. Implement `LLModelWrapper` for other models. |
| `generateTool`, `SWITCH_PERSONA` | Builds a typed tool, and the reserved name of the persona switch tool. |
| `generateUUID`, `toDict` | Small helpers. |
| Types | `Persona`, `Tool`, `FlowControl`, `RunnerConfig`, the message types and the rest of the model, listed in [`src/index.ts`](typescript/src/index.ts). |

The samples are not part of the package.

## Getting Started

Requirements: Node.js 22 or newer, and [Ollama](https://ollama.com) running with a model that supports tool calling. To try a sample first:

```sh
cd typescript
npm install
ollama pull qwen3.5:2b
npx tsx src/sample/weather/index.ts
```

To change the model or the Ollama address, copy `typescript/.env.sample` to `typescript/.env` and edit it.

### 1. Define your state

The state is any plain type you choose. Put the progress of the work in it, so that your instructions can say what is done and what remains, and nothing depends on reading the call history.

**`typescript/src/sample/weather/weather.ts`**

```ts
export type WeatherReportState = {
    reportByDay: Record<string, string>
    /** The days to report, both included, in YYYY-MM-DD; null until it is set. */
    range: { rangeFrom: string; rangeTo: string } | null
    /** The equipment getEquipment gave for each day (YYYY-MM-DD), i.e. which days it has been called for. */
    equipmentByDay: Record<string, string[]>
    /** Whether the agent has confirmed equipmentsToBring is complete; any change to the list clears it. */
    equipmentConfirmed: boolean
}
```

**`typescript/src/sample/weather/config.ts`**

```ts
export const initialWeatherState: WeatherReportState = {
    reportByDay: {},
    range: null,
    equipmentByDay: {},
    equipmentConfirmed: false,
}
```

The mart sample keeps progress per item: each basket line has a `status` and a `todoChecklists` that its tools tick off.

**`typescript/src/sample/mart/mart.ts`**

```ts
export type BasketItem = {
    id: string
    sku: string
    quantity: number
    status: 'requested' | 'ready'
    selectedOptions: Record<string,string>
    todoChecklists: Record<string, boolean>
}
```

Tools never change the state in place. They return a new state, and the runner replaces the old one.

### 2. Define your personas

**`typescript/src/framework/model.ts`**

```ts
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
```

| Field | What it is for |
|---|---|
| `name` | Unique id of the persona. It is what `switch_persona` takes, what is stamped on each message, and the key in `llModelsByPersona`. |
| `shortDescription` | What the other personas read when they decide whether to hand over to this one, written as "switch to me if you want X". It is a function of the state, so it can change: the mart cashier offers "to scan items into the basket" first and "to take the payment" once everything is scanned. |
| `longDescription` | The full instructions while this persona is active. It is a function because it generates the text dynamically from the state: what is done, what remains and what to do next, instead of a fixed prompt. |
| `tools` | The only tools the model can call while this persona is active. `switch_persona` is added automatically when there is another persona to switch to, so no persona may use that name. |
| `concludeLoop` | Optional feedback on a finished loop, called from your `updateHistory`. See [Sample of Use](#state-aware-skillset-instruction). |

Every persona needs a model in `llModelsByPersona`. The runner refuses to start otherwise.

### 3. Define your tools

Most tools wrap code you already have. In the weather sample, `getWeather` is a plain function in `weather.ts`. The tool adds a name, a description for the model, a zod schema for the arguments, and a reducer-style function: the validated arguments and the previous state go in, and `{ state, output }` comes out. `state` is the complete new state. `output` is what the model gets to read; leave it out when success says enough.

**`typescript/src/sample/weather/config.ts`**

```ts
const getWeatherTool = generateTool(
    "get_weather",
    "Get the weather condition and temperature (Celsius) of a day",
    z.object({ day: daySchema }),
    async ({ day }, state: WeatherReportState) => ({ state, output: getWeather(day) }),
)
```

A tool that changes the state returns a modified copy:

**`typescript/src/sample/weather/config.ts`**

```ts
const writeReport = generateTool(
    "write_report",
    "Save the weather report of a day in the range, replacing any earlier one",
    z.object({ day: daySchema, report: z.string().min(1) }),
    async ({ day, report }, state: WeatherReportState) => {
        assertInRange(day, state)
        return { state: { ...state, reportByDay: { ...state.reportByDay, [day]: report } } }
    },
)
```

If a tool throws, or the model's arguments do not match the schema, the run does not crash. The runner records a `failed` result with the message, so the model can correct itself.

### 4. Define the workflow functions

The `flowControl` of the config holds the three functions of the loop:

| Function | Receives | Returns |
|---|---|---|
| `composeMessages` | `firstUserQuery`, `history`, `persona`, `state`, `currentLoop` | The messages sent to the model. The stored history is not changed. |
| `guardrail` | `toolCalls`, `persona`, `state` | The tool calls to run. |
| `updateHistory` | `history`, `llmMessages`, `generatedMessagesForThisSingleLoop`, `composedPersona`, `currentPersona`, `state` | The new history, which replaces the old one. |

Both samples let every tool call through, because their tools only change data in memory:

**`typescript/src/sample/weather/config.ts`**

```ts
// Every tool only reads or changes the state in memory, so nothing needs blocking.
guardrail: async ({ toolCalls }) => [...toolCalls],
```

The guardrail is the place for a human in the loop, or to intervene in what the model suggested before any tool runs. It is asynchronous, so it can wait for an answer. Calls you leave out are blocked, and calls you return with other arguments run with those. This example asks before taking a payment:

```ts
import { createInterface } from "node:readline/promises";
import type { FlowControl, ToolCall } from "../../framework/model.js";
import type { MartState } from "./mart.js";

async function askHuman(question: string): Promise<boolean> {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const answer = await rl.question(`${question} (y/N) `);
    rl.close();
    return answer.trim().toLowerCase() === "y";
}

const NEEDS_APPROVAL = ["complete_payment"];

export const guardrail: FlowControl<MartState>["guardrail"] = async ({ toolCalls }) => {
    const approved: ToolCall[] = [];
    for (const call of toolCalls) {
        if (!NEEDS_APPROVAL.includes(call.name) || await askHuman(`Run ${call.name} ${JSON.stringify(call.args)}?`)) {
            approved.push(call); // or push({ ...call, args: changedArgs }) to change what runs
        }
    }
    return approved;
};
```

A blocked call is still recorded in the history, as a `failed` result saying that the guardrail blocked it, so the model knows it did not run.

Then put it together in a `RunnerConfig`: your personas, a model for each of them, the `flowControl`, and an `isTerminatingCondition` that says when the work is done.

**`typescript/src/sample/weather/config.ts`**

```ts
isTerminatingCondition: (reply, state) =>
    isComplete(state) && reply.some(call => FINISHING_TOOLS.includes(call.name)),
```

**`typescript/src/sample/weather/index.ts`**

```ts
const model = logging(new OllamaModel(modelName, baseUrl))
const runner = new NativeRunner(createWeatherConfig(model))
// ...
let { state, reply } = await runner.run({
    personaName: "weather_reporter",
    initialState: initialWeatherState,
    firstUserQuery: query,
    maxLoop: 30,
})
```

`OllamaModel` is a model wrapper for a local Ollama, and `logging()` wraps any model to print each loop and estimate the tokens. `runner.followUp({ userQuery, maxLoop })` continues the same conversation with its history, state and active persona.

Small local models often answer in words before the work is finished, and a reply without tool calls ends the run. The samples call `followUp` with a reminder up to three times when the state says the work is not complete.
