// Provider-agnostic LLM interface.
// The agent loop depends only on these types, so a future provider (OpenAI,
// Anthropic, a local model, …) can be dropped in by changing getProvider().

/** A tool the model may call. `parameters` is a JSON-Schema object. */
export interface ToolDef {
  name: string
  description: string
  parameters: Record<string, unknown>
}

/** A model's request to invoke a tool. */
export interface ToolCall {
  name: string
  args: Record<string, unknown>
}

/** One turn of model output: free text and/or tool calls. */
export interface LLMResult {
  text?: string
  toolCalls: ToolCall[]
}

/**
 * A single message in the conversation.
 * - 'user'  : human (or tool results relayed back to the model)
 * - 'model' : the assistant's prior turns
 * - 'tool'  : a tool result; `name` is the tool that produced it
 */
export interface LLMMessage {
  role: 'user' | 'model' | 'tool'
  content: string
  name?: string
}

/** The one method the agent loop needs. */
export interface LLMProvider {
  generate(
    messages: LLMMessage[],
    tools: ToolDef[],
    systemPrompt: string,
  ): Promise<LLMResult>
}
