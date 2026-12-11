import type { LoopConclusion, ToolResult, Tool, Persona } from "./framework/model.js";
import { generateTool } from "./framework/runner.js";
import { z } from "zod";

type MyState = {}

const makeCoffee: Tool<MyState> = generateTool(
  "make_coffee",
  "Brew a coffee",
  z.object({ drink: z.string() }),
  async (params, state: MyState) => ({ state }),
)
const prepareFood: Tool<MyState> = generateTool(
  "prepare_food",
  "Prepare the food, includes brewing",
  z.object({ food: z.string() }),
  async (params, state: MyState) => ({ state }),
)

const barista: Persona<MyState> = {
    name: "barista",
  shortDescription:  async (state: MyState):  Promise<string> => {
    return ""
  },
  // Full prompt while this persona is active; built from the current state.
  longDescription: async (state: MyState):  Promise<string> => {
    return ""

  },
  tools: [makeCoffee, prepareFood], // tools allowed while this persona is active
  // Optional helper, called from updateHistory. Not a step of the loop.
  concludeLoop: (input: {
    state: MyState;
    toolResults: readonly ToolResult[];
  }): LoopConclusion => {
    throw new Error()
  }
}
