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

`->` is a tool call made by the model and `<-` is its result. After the run, the program prints the saved reports, the equipment to bring, and whether the list was confirmed.

## Known limitation

Small models tend to answer before all the work is done, and a reply without a tool call ends the run. In one test run per model with the default request:

| Model | Reports saved | Equipment confirmed |
|---|---|---|
| `qwen3.5:2b` | yes | no |
| `ministral-3:3b` | yes | no |
| `granite4.1:3b` | no | yes |
| `nemotron-3-nano:4b` | stopped by a 140-second time limit; it kept calling a tool that does not exist | |

None of these finished both parts. A larger model may do better, but none has been tested.
