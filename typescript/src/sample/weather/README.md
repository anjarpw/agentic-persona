# Weather sample

Two personas share one conversation, backed by a model running locally in [Ollama](https://ollama.com):

- `weather_reporter` writes a report for each day in a date range.
- `equipment_planner` lists what to bring for those days and confirms the list.

The weather is simulated by `weather.ts`, so no weather service or API key is needed.

## Prerequisites

- Node.js 22 or newer
- Ollama, running on `http://localhost:11434`
- A model that supports tool calling (default: `qwen3.5:2b`)

## Setup

Run these from the `typescript` folder:

```sh
npm install
ollama pull qwen3.5:2b
```

If Ollama is not already running, start it with `ollama serve` in another terminal.

## Run

```sh
npx tsx src/sample/weather/index.ts
```

Without an argument, the request covers the next three days. To ask for something else:

```sh
npx tsx src/sample/weather/index.ts "Report the weather from 2026-12-20 to 2026-12-22, and tell me what to bring."
```

## Settings

To change the settings, copy `.env.sample` to `.env` in the `typescript` folder and edit it. Git ignores `.env`.

| Variable | Default | Meaning |
|---|---|---|
| `OLLAMA_MODEL` | `qwen3.5:2b` | Model to run; it must support tool calling |
| `OLLAMA_BASE_URL` | `http://localhost:11434` | Where Ollama is listening |

A variable set in your shell takes priority over `.env`.

PowerShell (the variable stays set for the rest of the terminal session):

```powershell
$env:OLLAMA_MODEL = "granite4.1:3b"
npx tsx src/sample/weather/index.ts
```

Bash:

```sh
OLLAMA_MODEL=granite4.1:3b npx tsx src/sample/weather/index.ts
```

Note that `npm run dev` does not run this sample: it still points at `src/index.ts`.

## Output

Each loop starts with its number and the active persona:

| Line | Meaning |
|---|---|
| `sent:` | The size of the call to the model: messages, tool definitions, words and estimated tokens |
| `says:` | A reply in words from the model |
| `->` | A tool call made by the model |
| `<-` | The result of a tool call |

The sizes count the messages and the tool definitions together; `(tools ~N)` is the share of the tool definitions. They are estimates: a token is taken as 4 characters, and the tokens added by the model's chat template are not counted.

After the run, the program prints the saved reports, the equipment to bring, and whether the list was confirmed.

## Known limitation

Small models tend to answer before all the work is done, and a reply without a tool call ends the run. In one test run per model with the default request:

| Model | Reports saved | Equipment confirmed |
|---|---|---|
| `qwen3.5:2b` | yes | no |
| `ministral-3:3b` | yes | no |
| `granite4.1:3b` | no | yes |
| `nemotron-3-nano:4b` | stopped by a 140-second time limit; it kept calling a tool that does not exist | |

None of these finished both parts. A larger model may do better, but none has been tested.

## Sample Log
```
Model: qwen3.5:2b
Request: Report the weather from 2026-12-12 to 2026-12-14, and tell me what to bring.


[loop 1] weather_reporter
  sent: 2 messages + 4 tools, 128 words, ~698 tokens (tools ~589)
  -> set_range {"rangeFrom":"2026-12-12","rangeTo":"2026-12-14"}
  <- set_range {"status":"success"}

[loop 2] weather_reporter
  sent: 4 messages + 4 tools, 141 words, ~745 tokens (tools ~589)
  -> get_weather {"day":"2026-12-12"}
  -> get_weather {"day":"2026-12-13"}
  -> get_weather {"day":"2026-12-14"}
  <- get_weather {"status":"success","output":{"condition":"rainy","temperature":26}}
  <- get_weather {"status":"success","output":{"condition":"cloudy","temperature":-10}}
  <- get_weather {"status":"success","output":{"condition":"sunny","temperature":-7}}

[loop 3] weather_reporter
  sent: 8 messages + 4 tools, 150 words, ~823 tokens (tools ~589)
  -> write_report {"day":"2026-12-12","report":"rainy, 26°C"}
  -> write_report {"day":"2026-12-13","report":"cloudy, -10°C"}
  -> write_report {"day":"2026-12-14","report":"sunny, -7°C"}
  <- write_report {"status":"success"}
  <- write_report {"status":"success"}
  <- write_report {"status":"success"}

[loop 4] weather_reporter
  sent: 12 messages + 4 tools, 155 words, ~866 tokens (tools ~589)
  says: Here is the weather report for your requested range:

**2026-12-12:** Rainy, 26°C
**2026-12-13:** Cloudy, -10°C
**2026-12-14:** Sunny, -7°C

Based on the weather conditions, you should bring an umbrella for the rainy day and a warm layer for the cloudy day. The sunny day is pleasant but still cool at -7°C.
  (not finished, reminder 1)

[loop 5] weather_reporter
  sent: 14 messages + 4 tools, 221 words, ~964 tokens (tools ~589)
  -> switch_persona {"persona":"equipment_planner"}
  <- switch_persona {"status":"success"}

[loop 6] equipment_planner
  sent: 4 messages + 4 tools, 144 words, ~653 tokens (tools ~499)
  -> get_equipment {"day":"2026-12-12"}
  -> get_equipment {"day":"2026-12-13"}
  -> get_equipment {"day":"2026-12-14"}
  <- get_equipment {"status":"success","output":["fan","raincoat","umbrella","boot"]}
  <- get_equipment {"status":"success","output":["heater","hot-chocolate","jacket","umbrella"]}
  <- get_equipment {"status":"success","output":["heater","hot-chocolate","jacket","sunscreen","eyeglass"]}

[loop 7] equipment_planner
  sent: 8 messages + 4 tools, 155 words, ~741 tokens (tools ~499)
  -> confirm_equipment {}

Reports:
  2026-12-12: rainy, 26°C
  2026-12-13: cloudy, -10°C
  2026-12-14: sunny, -7°C

Equipment to bring: fan, raincoat, umbrella, boot, heater, hot-chocolate, jacket, sunscreen, eyeglass
Equipment list confirmed: yes

LLM calls: 7, ~5490 input tokens in total, ~964 in the largest call
```