// Google Gemini implementation of LLMProvider, using the free-tier REST API.
// Model: gemini-2.0-flash, via :generateContent. Supports function calling.
import type {
  LLMMessage,
  LLMProvider,
  LLMResult,
  ToolCall,
  ToolDef,
} from './provider.ts'

const MODEL = 'gemini-2.0-flash'
const ENDPOINT = (key: string) =>
  `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${key}`

// --- Gemini wire-format types (only the parts we use) ---
interface GeminiPart {
  text?: string
  functionCall?: { name: string; args?: Record<string, unknown> }
  functionResponse?: { name: string; response: Record<string, unknown> }
}
interface GeminiContent {
  role: 'user' | 'model'
  parts: GeminiPart[]
}

/**
 * Convert our LLMMessage[] into Gemini `contents`.
 * - 'model' -> role 'model' with a text part
 * - 'user'  -> role 'user' with a text part
 * - 'tool'  -> role 'user' with a functionResponse part (tool output fed back)
 */
function toContents(messages: LLMMessage[]): GeminiContent[] {
  return messages.map((m) => {
    if (m.role === 'tool') {
      return {
        role: 'user',
        parts: [
          {
            functionResponse: {
              name: m.name ?? 'tool',
              // Gemini expects an object; wrap the stringified result.
              response: { result: m.content },
            },
          },
        ],
      }
    }
    return {
      role: m.role === 'model' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }
  })
}

/** Convert our ToolDef[] into Gemini's functionDeclarations block. */
function toTools(tools: ToolDef[]) {
  if (!tools.length) return undefined
  return [
    {
      functionDeclarations: tools.map((t) => ({
        name: t.name,
        description: t.description,
        parameters: t.parameters,
      })),
    },
  ]
}

export class GeminiProvider implements LLMProvider {
  constructor(private apiKey: string) {}

  async generate(
    messages: LLMMessage[],
    tools: ToolDef[],
    systemPrompt: string,
  ): Promise<LLMResult> {
    const body: Record<string, unknown> = {
      contents: toContents(messages),
      systemInstruction: { parts: [{ text: systemPrompt }] },
    }
    const toolBlock = toTools(tools)
    if (toolBlock) body.tools = toolBlock

    const res = await fetch(ENDPOINT(this.apiKey), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })

    if (!res.ok) {
      const detail = await res.text()
      throw new Error(`Gemini API error ${res.status}: ${detail}`)
    }

    const data = await res.json()
    // Collect text + functionCall parts from the first candidate.
    const parts: GeminiPart[] = data?.candidates?.[0]?.content?.parts ?? []

    const toolCalls: ToolCall[] = []
    let text = ''
    for (const p of parts) {
      if (p.functionCall) {
        toolCalls.push({
          name: p.functionCall.name,
          args: p.functionCall.args ?? {},
        })
      } else if (typeof p.text === 'string') {
        text += p.text
      }
    }

    return { text: text || undefined, toolCalls }
  }
}

/**
 * Factory + swap point. Reads GEMINI_API_KEY from the Deno environment.
 * Swap the returned provider here to change backends app-wide.
 */
export function getProvider(): LLMProvider {
  const key = Deno.env.get('GEMINI_API_KEY')
  if (!key) throw new Error('GEMINI_API_KEY is not set')
  return new GeminiProvider(key)
}
