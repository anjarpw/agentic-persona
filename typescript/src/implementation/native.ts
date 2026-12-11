import { compose } from "node:stream";
import type { AssistantMessage, Message, Persona, Tool, ToolCall, ToolMessage, ToolOutcome, UserMessage } from "../framework/model.js";
import { BaseRunner, type FollowUpArgs, type RunnerArgs, type RunnerResult } from "../framework/runner.js";
import { error } from "node:console";
import { prettifyError } from "zod";
import type { $ZodTypeInternals } from "zod/v4/core";
import { generateUUID, toDict } from "../framework/helper.js";


export type NativeRunnerState<T> = {
    currentPersona: Persona<T>
    currentState: T
    firstUserQuery: UserMessage
    historicalMessages: Message[]
    loop: number // current loop, counted from 1 and on across follow-ups; the first user query is loop 0
}



export class NativeRunner<T> extends BaseRunner<T> {
    protected nativeRunnerState: NativeRunnerState<T> | null = null
    private isRunning = false
    override async run(args: RunnerArgs<T>): Promise<RunnerResult<T>> {
        this.assertIdle()
        const { personaName, initialState, firstUserQuery, maxLoop } = args
        const currentPersona = this.getPersona(personaName)
        if (!currentPersona) {
            throw new Error(`This persona '${personaName}' does not exist`)
        }
        const userQuery: UserMessage = {
            role: 'user',
            content: firstUserQuery,
            id: generateUUID(),
            loop: 0,
            persona: personaName
        }
        this.nativeRunnerState = {
            currentPersona,
            currentState: initialState,
            firstUserQuery: userQuery,
            historicalMessages: [],
            loop: 0
        }
        return await this.runLoopExclusively(maxLoop)
    }
    override async followUp(args: FollowUpArgs): Promise<RunnerResult<T>> {
        this.assertIdle()
        if (!this.nativeRunnerState) {
            throw new Error(`There is no conversation to follow up on; call run first`)
        }
        const userMessage: UserMessage = {
            role: 'user',
            content: args.userQuery,
            id: generateUUID(),
            loop: this.nativeRunnerState.loop + 1, // the loop that answers it
            persona: this.nativeRunnerState.currentPersona.name
        }
        // Unlike the first query this is part of the history, so updateHistory may drop it.
        this.nativeRunnerState.historicalMessages = [...this.nativeRunnerState.historicalMessages, userMessage]
        return await this.runLoopExclusively(args.maxLoop)
    }
    // One runner holds one conversation, so two calls at once would overwrite each other.
    private assertIdle() {
        if (this.isRunning) {
            throw new Error(`This runner is already running; use another runner for another conversation`)
        }
    }
    private async runLoopExclusively(maxLoop: number): Promise<RunnerResult<T>> {
        this.isRunning = true
        try {
            return await this.runLoop(maxLoop)
        } finally {
            this.isRunning = false
        }
    }
    updateMessageHistory(composedPersona: Persona<T>, llmMessages: Message[], generatedMessagesForThisSingleLoop: Message[]) {
        if (!this.nativeRunnerState) {
            throw new Error(`The native runner state must be instantiated first`)
        }
        this.nativeRunnerState.historicalMessages = this.runnerConfig.flowControl.updateHistory({
            history: this.nativeRunnerState.historicalMessages,
            llmMessages,
            generatedMessagesForThisSingleLoop,
            composedPersona,
            currentPersona: this.nativeRunnerState.currentPersona,
            state: this.nativeRunnerState.currentState,
        })
    }
    async invokeTools(refinedReply: AssistantMessage, tools: Tool<T>[]): Promise<ToolMessage[]> {
        if (!this.nativeRunnerState) {
            throw new Error(`The native runner state must be instantiated first`)
        }
        const toolCalls = refinedReply.toolCalls
        const toolByName = toDict<Tool<T, any>>(tools, (p: Tool<T>) => p.name)
        const messages: ToolMessage[] = []
        for (const tc of toolCalls) {
            const tool = toolByName[tc.name]
            let result: ToolOutcome = { status: "success" }
            try {
                if (!tool) {
                    throw new Error(`The '${tc.name}' is not found`)
                }
                const params = await tool.schema.safeParseAsync(tc.args)
                if (!params.success) {
                    throw new Error(`Invalid arguments for '${tc.name}': ${prettifyError(params.error)}`)
                }
                const { state, output } = await tool.run(params.data, this.nativeRunnerState.currentState)
                this.nativeRunnerState.currentState = state
                if (output !== undefined) {
                    result = { status: "success", output }
                }
            } catch (e) {
                result = { status: "failed", error: e instanceof Error ? e.message : String(e) }
            }
            messages.push(this.toToolMessage(tc, refinedReply, result))
        }
        return messages
    }
    private toToolMessage(toolCall: ToolCall, reply: AssistantMessage, result: ToolOutcome): ToolMessage {
        return {
            role: "tool",
            toolResult: {
                toolCallId: toolCall.id,
                result,
                name: toolCall.name,
                args: toolCall.args
            },
            id: generateUUID(),
            persona: reply.persona,
            loop: reply.loop
        }
    }
    async refineReply(reply: AssistantMessage): Promise<AssistantMessage> {
        if (!this.nativeRunnerState) {
            throw new Error(`The native runner state must be instantiated first`)
        }
        const currentPersona = this.getPersona(reply.persona)
        if (!currentPersona) {
            throw new Error(`Cannot get the '${reply.persona}' persona`)
        }
        const newToolCalls = await this.runnerConfig.flowControl.guardrail({
            toolCalls: reply.toolCalls,
            persona: currentPersona,
            state: this.nativeRunnerState?.currentState
        })
        return {
            ...reply,
            id: generateUUID(),
            toolCalls: newToolCalls
        }
    }
    async invokeLlm(messagesForLlm: Message[], tools: Tool<T>[]): Promise<AssistantMessage> {
        if (!this.nativeRunnerState) {
            throw new Error(`The native runner state must be instantiated first`)
        }
        const model = this.runnerConfig.llModelsByPersona[this.nativeRunnerState?.currentPersona.name]
        if (!model) {
            throw new Error(`LLModel for '${this.nativeRunnerState?.currentPersona.name}' cannot be found`)
        }
        const persona = this.nativeRunnerState.currentPersona.name
        const reply = await model.invoke(messagesForLlm, tools)
        // The model wrapper can't know the active persona or loop number, so stamp them here.
        return { ...reply, persona, loop: this.nativeRunnerState.loop }
    }
    async composeMessagesForLlm(): Promise<Message[]> {
        if (!this.nativeRunnerState) {
            throw new Error(`The native runner state must be instantiated first`)
        }
        return await this.runnerConfig.flowControl.composeMessages({
            firstUserQuery: this.nativeRunnerState.firstUserQuery,
            history: this.nativeRunnerState.historicalMessages,
            persona: this.nativeRunnerState.currentPersona,
            state: this.nativeRunnerState.currentState,
            currentLoop: this.nativeRunnerState.loop
        })

    }

    private async runLoop(maxLoop: number): Promise<RunnerResult<T>> {
        if (!this.nativeRunnerState) {
            throw new Error(`The native runner state must be instantiated first`)
        }
        const runnerState = this.nativeRunnerState
        const lastLoop = runnerState.loop + maxLoop
        while (runnerState.loop < lastLoop) {
            runnerState.loop++
            // compose messages
            let composedPersona = this.nativeRunnerState.currentPersona
            const tools = await this.getAvailableTools(composedPersona, runnerState.currentState, (target) => {
                runnerState.currentPersona = target
            })
            const llmMessages: Message[] = await this.composeMessagesForLlm()
            const reply: AssistantMessage = await this.invokeLlm(llmMessages, tools)
            if (reply.role != "assistant") {
                throw new Error("reply's role is not assistant")
            }
            const refinedReply = await this.refineReply(reply)
            const invokedMessages: Message[] = await this.invokeTools(refinedReply, tools)
            // History keeps blocked calls too, each answered with a failure, so the model learns of the block.
            const blockedCalls = reply.toolCalls.filter(tc => !refinedReply.toolCalls.some(approved => approved.id === tc.id))
            const blockedMessages = blockedCalls.map(tc =>
                this.toToolMessage(tc, refinedReply, { status: "failed", error: `The '${tc.name}' call was blocked by the guardrail` }))
            const recordedReply: AssistantMessage = { ...refinedReply, toolCalls: [...refinedReply.toolCalls, ...blockedCalls] }
            this.updateMessageHistory(composedPersona, llmMessages, [recordedReply, ...invokedMessages, ...blockedMessages])
            // Checked after the tools have run, so the final reply's calls take effect too.
            // A reply without tool calls is an answer in words, which always ends the run.
            if (reply.toolCalls.length === 0 || this.runnerConfig.isTerminatingCondition(reply.toolCalls, runnerState.currentState)) {
                return { state: runnerState.currentState, reply: reply.content }
            }
        }
        throw new Error(`Reached the maximum of ${maxLoop} loops without terminating`)
    }

}

