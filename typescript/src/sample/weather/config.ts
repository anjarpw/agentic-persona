import { z } from "zod";
import { generateUUID } from "../../framework/helper.js";
import type { LLModelWrapper, Persona, RunnerConfig, SystemMessage } from "../../framework/model.js";
import { generateTool } from "../../framework/runner.js";
import { getEquipment, getWeather, type WeatherReportState } from "./weather.js";

export const initialWeatherState: WeatherReportState = {
    reportByDay: {},
    range: null,
    equipmentByDay: {},
    equipmentConfirmed: false,
}

const MS_PER_DAY = 24 * 60 * 60 * 1000

// Every day of the range, both ends included; empty until the range is set.
function daysInRange(range: WeatherReportState["range"]): string[] {
    if (!range) {
        return []
    }
    const days: string[] = []
    for (let ms = Date.parse(range.rangeFrom); ms <= Date.parse(range.rangeTo); ms += MS_PER_DAY) {
        days.push(new Date(ms).toISOString().slice(0, 10))
    }
    return days
}

export function equipmentsToBring(state: WeatherReportState): string[] {
    return [...new Set(Object.values(state.equipmentByDay).flat())]
}

const daysWithoutReport = (state: WeatherReportState) =>
    daysInRange(state.range).filter(day => !(day in state.reportByDay))

const daysWithoutEquipment = (state: WeatherReportState) =>
    daysInRange(state.range).filter(day => !(day in state.equipmentByDay))

export function isComplete(state: WeatherReportState): boolean {
    return state.range !== null && daysWithoutReport(state).length === 0 && state.equipmentConfirmed
}

function assertInRange(day: string, state: WeatherReportState) {
    if (!daysInRange(state.range).includes(day)) {
        throw new Error(`${day} is not in the range to report; set the range first`)
    }
}

const daySchema = z.iso.date().describe("YYYY-MM-DD")

const setRange = generateTool(
    "set_range",
    "Set the days to report, both ends included",
    z.object({ rangeFrom: daySchema, rangeTo: daySchema }),
    async ({ rangeFrom, rangeTo }, state: WeatherReportState) => {
        if (rangeFrom > rangeTo) {
            throw new Error(`rangeFrom ${rangeFrom} is after rangeTo ${rangeTo}`)
        }
        const range = { rangeFrom, rangeTo }
        const days = new Set(daysInRange(range))
        // Days that fell out of the range take their report and equipment with them.
        const keep = <V>(byDay: Record<string, V>) =>
            Object.fromEntries(Object.entries(byDay).filter(([day]) => days.has(day)))
        const unchanged = state.range?.rangeFrom === rangeFrom && state.range.rangeTo === rangeTo
        return {
            state: {
                range,
                reportByDay: keep(state.reportByDay),
                equipmentByDay: keep(state.equipmentByDay),
                equipmentConfirmed: unchanged && state.equipmentConfirmed,
            },
        }
    },
)

const getWeatherTool = generateTool(
    "get_weather",
    "Get the weather condition and temperature (Celsius) of a day",
    z.object({ day: daySchema }),
    async ({ day }, state: WeatherReportState) => ({ state, output: getWeather(day) }),
)

const writeReport = generateTool(
    "write_report",
    "Save the weather report of a day in the range, replacing any earlier one",
    z.object({ day: daySchema, report: z.string().min(1) }),
    async ({ day, report }, state: WeatherReportState) => {
        assertInRange(day, state)
        return { state: { ...state, reportByDay: { ...state.reportByDay, [day]: report } } }
    },
)

const getEquipmentTool = generateTool(
    "get_equipment",
    "Get the equipment for a day in the range and add it to the list to bring",
    z.object({ day: daySchema }),
    async ({ day }, state: WeatherReportState) => {
        assertInRange(day, state)
        const equipment = getEquipment(getWeather(day))
        const isNewDay = !(day in state.equipmentByDay)
        return {
            state: {
                ...state,
                equipmentByDay: { ...state.equipmentByDay, [day]: equipment },
                equipmentConfirmed: !isNewDay && state.equipmentConfirmed,
            },
            output: equipment,
        }
    },
)

const confirmEquipment = generateTool(
    "confirm_equipment",
    "Confirm the list of equipment to bring is complete",
    z.object({}),
    async (_params, state: WeatherReportState) => {
        if (!state.range) {
            throw new Error(`The range is not set yet`)
        }
        const missing = daysWithoutEquipment(state)
        if (missing.length > 0) {
            throw new Error(`Call get_equipment first for: ${missing.join(", ")}`)
        }
        return { state: { ...state, equipmentConfirmed: true } }
    },
)

const describeRange = (state: WeatherReportState) =>
    state.range ? `${state.range.rangeFrom} to ${state.range.rangeTo}` : "not set"

const listOrNone = (items: string[]) => items.length > 0 ? items.join(", ") : "none"

// Spelled out for the model: small models otherwise answer before both parts are done.
function nextStep(state: WeatherReportState, persona: "weather_reporter" | "equipment_planner"): string {
    if (!state.range) {
        return "call set_range"
    }
    const unreported = daysWithoutReport(state)
    const unequipped = daysWithoutEquipment(state)
    if (persona === "weather_reporter") {
        if (unreported.length > 0) {
            return `call get_weather and then write_report for ${unreported.join(", ")}`
        }
        if (!state.equipmentConfirmed) {
            return "call switch_persona with equipment_planner"
        }
    } else {
        if (unequipped.length > 0) {
            return `call get_equipment for ${unequipped.join(", ")}`
        }
        if (!state.equipmentConfirmed) {
            return "call confirm_equipment"
        }
        if (unreported.length > 0) {
            return "call switch_persona with weather_reporter"
        }
    }
    return "nothing is left to do, answer the user"
}

const ONLY_TOOLS = "Do not answer in text while a tool call is still needed, and never make up the weather."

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

const equipmentPlanner: Persona<WeatherReportState> = {
    name: "equipment_planner",
    shortDescription: async () => "switch to me if you want to know what equipment to bring",
    longDescription: async state => [
        "You plan what to bring. Call get_equipment for every day in the range,",
        "then confirm_equipment. Set the range first if it is not set.",
        `Range: ${describeRange(state)}`,
        `Days without equipment: ${state.range ? listOrNone(daysWithoutEquipment(state)) : "unknown"}`,
        `Equipment to bring so far: ${listOrNone(equipmentsToBring(state))}`,
        `Equipment list confirmed: ${state.equipmentConfirmed ? "yes" : "no"}`,
        `Days without a report: ${state.range ? listOrNone(daysWithoutReport(state)) : "unknown"}`,
        ONLY_TOOLS,
        `Next step: ${nextStep(state, "equipment_planner")}`,
    ].join("\n"),
    tools: [setRange, getEquipmentTool, confirmEquipment],
}

// Calls that can finish the work; other calls never end the run, so follow-ups can still look things up.
const FINISHING_TOOLS = [writeReport.name, confirmEquipment.name]

export function createWeatherConfig(model: LLModelWrapper): RunnerConfig<WeatherReportState> {
    return {
        personas: [weatherReporter, equipmentPlanner],
        llModelsByPersona: {
            [weatherReporter.name]: model,
            [equipmentPlanner.name]: model,
        },
        isTerminatingCondition: (reply, state) =>
            isComplete(state) && reply.some(call => FINISHING_TOOLS.includes(call.name)),
        flowControl: {
            composeMessages: async ({ firstUserQuery, history, persona, state }) => {
                const system: SystemMessage = {
                    role: "system",
                    content: await persona.longDescription(state),
                    id: generateUUID(),
                    persona: persona.name,
                    loop: history.at(-1)?.loop ?? firstUserQuery.loop,
                }
                return [system, firstUserQuery, ...history]
            },
            // Every tool only reads or changes the state in memory, so nothing needs blocking.
            guardrail: async ({ toolCalls }) => [...toolCalls],
            updateHistory: ({ history, generatedMessagesForThisSingleLoop, composedPersona, currentPersona }) => {
                if(currentPersona != composedPersona){
                    return [...generatedMessagesForThisSingleLoop]
                }
                return [...history, ...generatedMessagesForThisSingleLoop]
            }
        },
    }
}
