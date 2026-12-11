import { compose } from "node:stream";
import type { Message, Persona, Tool, ToolOutcome } from "../framework/model.js";
import { BaseRunner } from "../framework/runner.js";
import { error } from "node:console";
import type { ZodTypeAny } from "zod";
import type { $ZodTypeInternals } from "zod/v4/core";
import { generateUUID, toDict } from "../helper.js";


type NativeRunnerState<T> = {
    currentPersona: Persona<T>
    currentState: T
    firstUserQuery: Message
    historicalMessages: Message[]
}

export class NativeRunner<T> extends BaseRunner<T> {
    protected nativeRunnerState: NativeRunnerState<T> | null = null
    override async run(personaName: string, initialState: T, firstUserQuery: string): Promise<T> {
        const currentPersona = this.getPersona(personaName)
        if(!currentPersona){
            throw new Error(`This persona '${personaName}' does not exist`)
        }
        this.nativeRunnerState = {
            currentPersona,
            currentState: initialState,
            firstUserQuery: {
                role: 'user', 
                content: firstUserQuery, 
                id: generateUUID(),
                loop: 0,
                persona: personaName
            },
            historicalMessages: []
        }
        return await this.runLoop()
    }
    updateMessageHistory(composedPersona: Persona<T>, llmMessages: Message[], generatedMessagesForThisSingleLoop: Message[]) {
        if(!this.nativeRunnerState){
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
    async invokeTools(refinedReply: Message & {role: 'assistant'}): Promise<(Message & {role: 'tool'})[]> {
        if(!this.nativeRunnerState){
            throw new Error(`The native runner state must be instantiated first`)
        }
        const toolCalls = refinedReply.toolCalls
        const persona = this.getPersona(refinedReply.persona)
        if(!persona){
            throw new Error(`The '${refinedReply.persona}' is not found`)
        }
        const toolByName = toDict<Tool<T, any>>(persona.tools, (p: Tool<T>) => p.name)
        const messages: (Message & {role: 'tool'})[] = []
        for(const tc of toolCalls){
            const tool = toolByName[tc.name]
            let result: ToolOutcome = {status: "success"}
            try{
                if(!tool){
                    throw new Error(`The '${tc.name}' is not found`)
                }
                this.nativeRunnerState.currentState = await tool.run(tc.args, this.nativeRunnerState.currentState)
            }catch(e){
                result = {status: "failed", error: e instanceof Error ? e.message : String(e)}
            }
            messages.push({
                role: "tool",
                toolResult: {
                    toolCallId: tc.id,
                    result: result,
                    name: tc.name,
                    args: tc.args
                },
                id: generateUUID(),
                persona: refinedReply.persona,
                loop: refinedReply.loop
            })
        }
        return messages
    }
    async refineReply(reply: Message & {role: "assistant"}): Promise<Message & {role: "assistant"}> {
        if(!this.nativeRunnerState){
            throw new Error(`The native runner state must be instantiated first`)
        }
        const currentPersona = this.getPersona(reply.persona)
        if(!currentPersona){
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
    async invokeLlm(messagesForLlm: Message[]): Promise<Message & {role: "assistant"}> {
        if(!this.nativeRunnerState){
            throw new Error(`The native runner state must be instantiated first`)
        }
        const model = this.runnerConfig.llModelsByPersona[this.nativeRunnerState?.currentPersona.name]
        if(!model){
            throw new Error(`LLModel for '${this.nativeRunnerState?.currentPersona.name}' cannot be found`)
        }
        return model.invoke(messagesForLlm, this.nativeRunnerState.currentPersona.tools)
    }
    async composeMessagesForLlm(): Promise<Message[]> {
        if(!this.nativeRunnerState){
            throw new Error(`The native runner state must be instantiated first`)
        }
        return await this.runnerConfig.flowControl.composeMessages({
            history: this.nativeRunnerState.historicalMessages,
            persona: this.nativeRunnerState.currentPersona,
            state: this.nativeRunnerState.currentState
        }) 

    }

    private async runLoop(): Promise<T>{
        if(!this.nativeRunnerState){
            throw new Error(`The native runner state must be instantiated first`)
        }
        let repeatingCondition = () => true
        while(repeatingCondition()){
            // compose messages
            let composedPersona = this.nativeRunnerState.currentPersona
            const llmMessages: Message[] = await this.composeMessagesForLlm()
            const reply: Message & {role: "assistant"} = await this.invokeLlm(llmMessages)
            if(this.runnerConfig.isTerminatingCondition(reply.toolCalls, this.nativeRunnerState.currentState)){
                break
            }
            if(reply.role != "assistant"){
                throw new Error("reply's role is not assistant")
            }
            const refinedReply = await this.refineReply(reply)
            const invokedMessages: Message[] = await this.invokeTools(refinedReply)
            this.updateMessageHistory(composedPersona, llmMessages, [refinedReply, ...invokedMessages])
        }
        return this.nativeRunnerState.currentState
    }    
    
}

