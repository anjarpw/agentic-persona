import { z } from "zod";
import { generateUUID } from "../../framework/helper.js";
import type { LLModelWrapper, LoopConclusion, Persona, RunnerConfig, SystemMessage, ToolResult } from "../../framework/model.js";
import { generateTool } from "../../framework/runner.js";
import {
    CashierActivityLog,
    generateBasketItemId,
    generateChecklistInstruction,
    InstructionWords,
    isChecklistCompleted,
    type BasketItem,
    type Item,
    type MartState,
} from "./mart.js";

type ItemType = Item["itemType"]

const findItem = (state: MartState, sku: string) => state.availableItems.find(item => item.sku === sku)

const linesOfType = (state: MartState, itemType: ItemType) =>
    state.basket.filter(line => findItem(state, line.sku)?.itemType === itemType)

const stepsToDo = (line: BasketItem) =>
    Object.keys(line.todoChecklists).filter(step => !line.todoChecklists[step])

const unreadyLines = (state: MartState, itemType: ItemType) =>
    linesOfType(state, itemType).filter(line => line.status !== "ready")

export function isComplete(state: MartState): boolean {
    return state.paymentCompleted
}

function assertOpen(state: MartState) {
    if (state.paymentCompleted) {
        throw new Error("The payment is completed; this order is closed")
    }
}

// Every option of the item gets a value: the chosen one, or the first listed if the customer did not say.
function selectOptions(item: Item, chosen: Record<string, string>): Record<string, string> {
    for (const [name, value] of Object.entries(chosen)) {
        const allowed = item.options[name]
        if (!allowed) {
            throw new Error(`${item.sku} has no option '${name}'; it has: ${listOrNone(str => str, Object.keys(item.options))}`)
        }
        if (!allowed.includes(value)) {
            throw new Error(`'${value}' is not a ${name} of ${item.sku}; choose one of: ${allowed.join(", ")}`)
        }
    }
    return Object.fromEntries(
        Object.entries(item.options).map(([name, allowed]) => [name, chosen[name] ?? allowed[0]!]),
    )
}

// Ticks one step of a basket line, and hands the line to `record` for the activity log.
function completeStep(
    state: MartState,
    basketItemId: string,
    step: string,
    record: (line: BasketItem) => void,
): MartState {
    assertOpen(state)
    const line = state.basket.find(l => l.id === basketItemId)
    if (!line) {
        throw new Error(`There is no basket item ${basketItemId}`)
    }
    if (line.todoChecklists[step] !== false) {
        throw new Error(`'${step}' is not a step to do for ${basketItemId}${listOrNone(str => `; still to do: ${str}`, stepsToDo(line), "")}`)
    }
    const todoChecklists = { ...line.todoChecklists, [step]: true }
    const done: BasketItem = { ...line, todoChecklists, status: isChecklistCompleted(todoChecklists) }
    record(done)
    return { ...state, basket: state.basket.map(l => l.id === basketItemId ? done : l) }
}

const basketItemId = z.string().describe("Id of the basket item, e.g. B1")

function generateTools(log: CashierActivityLog) {
    const scanItem = generateTool(
        "scan_item",
        "Put an item of the customer's order into the basket. Options left out get the first listed value",
        z.object({
            sku: z.string(),
            quantity: z.int().positive(),
            options: z.record(z.string(), z.string()).optional()
                .describe('Chosen options, e.g. {"temperature":"iced"}'),
        }),
        async ({ sku, quantity, options }, state: MartState) => {
            assertOpen(state)
            const item = findItem(state, sku)
            if (!item) {
                throw new Error(`There is no item with sku '${sku}'`)
            }
            if (quantity > item.quantity) {
                throw new Error(`Only ${item.quantity} of ${sku} left`)
            }
            const requested: BasketItem = {
                id: generateBasketItemId(state.basket),
                sku,
                quantity,
                status: "requested",
                selectedOptions: selectOptions(item, options ?? {}),
                todoChecklists: {},
            }
            const todoChecklists = generateChecklistInstruction(requested)
            const line = { ...requested, todoChecklists, status: isChecklistCompleted(todoChecklists) }
            log.scan(line)
            return {
                state: {
                    ...state,
                    basket: [...state.basket, line],
                    availableItems: state.availableItems.map(i =>
                        i.sku === sku ? { ...i, quantity: i.quantity - quantity } : i),
                    allItemsScanned: false,
                },
                output: { basketItemId: line.id },
            }
        },
    )

    const confirmAllScanned = generateTool(
        "confirm_all_scanned",
        "Confirm every item of the customer's order is in the basket",
        z.object({}),
        async (_params, state: MartState) => {
            assertOpen(state)
            if (state.basket.length === 0) {
                throw new Error("The basket is empty; call scan_item first")
            }
            return { state: { ...state, allItemsScanned: true } }
        },
    )

    const completePayment = generateTool(
        "complete_payment",
        "Take the customer's payment and close the order, once every item is scanned and ready",
        z.object({}),
        async (_params, state: MartState) => {
            assertOpen(state)
            if (!state.allItemsScanned) {
                throw new Error("Call confirm_all_scanned first")
            }
            const unready = state.basket.filter(line => line.status !== "ready")
            if (unready.length > 0) {
                throw new Error(`Not ready yet: ${unready.map(line => line.id).join(", ")}`)
            }
            log.completePayment()
            return { state: { ...state, paymentCompleted: true } }
        },
    )

    const addIce = generateTool(
        "add_ice",
        "Add ice to a drink",
        z.object({ basketItemId }),
        async ({ basketItemId }, state: MartState) => ({
            state: completeStep(state, basketItemId, InstructionWords.ADDING_ICE, line => log.addIce(line)),
        }),
    )

    const addSyrup = generateTool(
        "add_syrup",
        "Add syrup to a drink",
        z.object({ basketItemId, flavor: z.string() }),
        async ({ basketItemId, flavor }, state: MartState) => ({
            state: completeStep(state, basketItemId, InstructionWords.ADDING_SYRUP, line => log.addSyrup(line, flavor)),
        }),
    )

    const addMilk = generateTool(
        "add_milk",
        "Add milk to a drink",
        z.object({ basketItemId, variant: z.string() }),
        async ({ basketItemId, variant }, state: MartState) => ({
            state: completeStep(state, basketItemId, InstructionWords.ADDING_MILK, line => log.addMilk(line, variant)),
        }),
    )

    const addSugar = generateTool(
        "add_sugar",
        "Add sugar to a drink",
        z.object({ basketItemId, level: z.string() }),
        async ({ basketItemId, level }, state: MartState) => ({
            state: completeStep(state, basketItemId, InstructionWords.ADDING_SUGAR, line => log.addSugar(line, level)),
        }),
    )

    const addUtensil = generateTool(
        "add_utensil",
        "Add cutlery to a food item",
        z.object({ basketItemId, cutlery: z.string() }),
        async ({ basketItemId, cutlery }, state: MartState) => ({
            state: completeStep(state, basketItemId, InstructionWords.ADDING_UTENSIL, line => log.addUtensil(line, cutlery)),
        }),
    )

    const reheat = generateTool(
        "reheat",
        "Reheat a food item",
        z.object({ basketItemId }),
        async ({ basketItemId }, state: MartState) => ({
            state: completeStep(state, basketItemId, InstructionWords.REHEATING, line => log.reheat(line)),
        }),
    )

    return {
        cashier: [scanItem, confirmAllScanned, completePayment],
        barista: [addIce, addSyrup, addMilk, addSugar],
        kitchen: [addUtensil, reheat],
    }
}

const listOrNone = (format: (list: string) => string, items: string[], none = "none") =>
    items.length > 0 ? format(items.join(", ")) : none

const describeBasket = (lines: BasketItem[]) => lines.length === 0 ? "empty" : lines
    .map(line => `- for item id: ${line.id}, (basket item ${line.sku})${listOrNone(str => `, you need to: ${str}`, stepsToDo(line), "")}`)
    .join("\n")

const describeMenu = (state: MartState) => state.availableItems
    .map(item => {
        const options = Object.entries(item.options).map(([name, values]) => `${name}=${values.join("|")}`)
        return `- ${item.sku} (${item.name}), ${item.quantity} left, options: ${listOrNone(str => str, options)}`
    })
    .join("\n")

// Spelled out for the model: small models otherwise answer before the order is done.
function nextStep(state: MartState, persona: "cashier" | "barista" | "kitchen"): string {
    if (state.paymentCompleted) {
        return "nothing is left to do, answer the user"
    }
    const own: ItemType | null = persona === "barista" ? "coffee" : persona === "kitchen" ? "food" : null
    if (own) {
        const unready = unreadyLines(state, own)
        if (unready.length > 0) {
            return `do these steps: ${unready.map(line => `${line.id} ${stepsToDo(line).join(" and ")}`).join("; ")}`
        }
    }
    if (!state.allItemsScanned) {
        return persona === "cashier"
            ? "call scan_item for each item of the order not yet in the basket, then confirm_all_scanned"
            : "call switch_persona with cashier"
    }
    if (persona !== "barista" && unreadyLines(state, "coffee").length > 0) {
        return "call switch_persona with barista if there is coffee in basket items that needs to prepared."
    }
    if (persona !== "kitchen" && unreadyLines(state, "food").length > 0) {
        return "call switch_persona with kitchen if there is food in basket items that needs to prepared."
    }
    return persona === "cashier" ? "call complete_payment" : "call switch_persona with cashier"
}

const ONLY_TOOLS = "Do not answer in text while a tool call is still needed."

// For the barista and the kitchen. The words go along with the tool call, as a reply in words alone ends the run.
function replyRule(state: MartState, itemType: ItemType): string {
    if (unreadyLines(state, itemType).length > 0) {
        return ONLY_TOOLS
    }
    if (state.paymentCompleted) {
        return `No ${itemType} to prepare.`
    }
    return `No ${itemType} to prepare. Say you need to switch to another role, in the same reply as your switch_persona call.`
}

export function createMartConfig(
    model: LLModelWrapper,
    log: CashierActivityLog = new CashierActivityLog(),
): RunnerConfig<MartState> {
    const tools = generateTools(log)

    const cashier: Persona<MartState> = {
        name: "cashier",
        shortDescription: async state => state.allItemsScanned
            ? "switch to me to take the payment"
            : "switch to me to scan items into the basket",
        longDescription: async state => {
            const arr = [
                "You are the cashier of a mart."
            ]
            if (!state.allItemsScanned) {
                arr.push(
                    "Scan every item the customer orders, once each, then confirm_all_scanned.",
                    "Please take note that coffee drinks or meal may have options to choose. Please ensure you have filled all the options.",
                    `Items for sale:\n${describeMenu(state)}`,
                    `Basket:\n${describeBasket(state.basket)}`,
                )
            } else {
                arr.push(
                    `All items are scanned. Number of items: ${state.basket.reduce((total, line) => total + line.quantity, 0)}`,
                    "Proceed to payment when every item is ready, otherwise handed it over to barista or kitchen.",
                    `Paid: ${state.paymentCompleted ? "yes" : "no"}`,
                )
            }
            arr.push(ONLY_TOOLS, `Next step: ${nextStep(state, "cashier")}`)

            return arr.join("\n")
        },
        tools: tools.cashier,
    }

    const barista: Persona<MartState> = {
        name: "barista",
        shortDescription: async () => "switch to me if a coffee in the basket has steps to do",
        longDescription: async state => {
            const arr = [
                "You are a barista. Do every step to do of the coffees in the basket."
            ]
            const hasCoffeeToBePrepared = unreadyLines(state, "coffee").length > 0
            if (!hasCoffeeToBePrepared) {
                arr.push(
                    'Currently, no coffee that needs to be prepared.',
                    replyRule(state, "coffee"),
                    `Next step: ${nextStep(state, "barista")}`,
                )
            } else {
                arr.push(
                    "A step is done by adding ice, milk, sugar, syrup.",
                    "Some request may skip several adds-on (hot coffee doesn't have ice, americano doesn't require milk)",
                    `Coffees:\n${describeBasket(linesOfType(state, "coffee"))}`,
                );
            }

            return arr.join("\n")
        }
        ,
        concludeLoop: (input: {
            state: MartState;
            toolResults: readonly ToolResult[];
        }): LoopConclusion => {
            if (unreadyLines(input.state, "coffee").length > 0) {
                return {}
            }
            return { stateChangesComment: "No coffee left to prepare. Switch to another role." }
        },
        tools: tools.barista,
    }

    const kitchen: Persona<MartState> = {
        name: "kitchen",
        shortDescription: async () => "switch to me if a food item in the basket has steps to do",
        longDescription: async state => {
            const arr = [
                "You prepare the food. Do every step to do of the food items in the basket."
            ]
            const hasFoodToBePrepared = unreadyLines(state, "food").length > 0
            if (!hasFoodToBePrepared) {
                arr.push(
                    'Currently, no food that needs to be prepared.',
                    replyRule(state, "food"),
                    `Next step: ${nextStep(state, "kitchen")}`,
                )
            } else {
                arr.push(
                    "A step is done by adding utensil if requested and may require reheating",
                    `Food items:\n${describeBasket(linesOfType(state, "food"))}`,
                )
            }

            return arr.join("\n")
        },
        concludeLoop: ({ state }): LoopConclusion => {
            if (unreadyLines(state, "food").length > 0) {
                return {}
            }
            return { stateChangesComment: "No food left to prepare. Switch to another role." }
        },
        tools: tools.kitchen,
    }

    return {
        personas: [cashier, barista, kitchen],
        llModelsByPersona: {
            [cashier.name]: model,
            [barista.name]: model,
            [kitchen.name]: model,
        },
        isTerminatingCondition: (reply, state) =>
            isComplete(state) && reply.some(call => call.name === "complete_payment"),
        flowControl: {
            composeMessages: async ({ firstUserQuery, history, persona, state, currentLoop }) => {
                const system: SystemMessage = {
                    role: "system",
                    content: await persona.longDescription(state),
                    id: generateUUID(),
                    persona: persona.name,
                    loop: currentLoop,
                }
                console.log(system.content)
                return [system, firstUserQuery, ...history.filter(h => h.persona == persona.name || h.loop > currentLoop - 2)]
            },
            // Every tool only changes the state and the log in memory, so nothing needs blocking.
            guardrail: async ({ toolCalls }) => [...toolCalls],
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
        },
    }
}
