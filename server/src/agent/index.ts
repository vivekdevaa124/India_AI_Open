import { detectLLMConfig } from '../config.js';
import type { ChatMessage, User } from '../types.js';
import { runLlmAgent, type AgentCallbacks, type AgentRunResult } from './llmAgent.js';
import { UserMcpSession } from './mcpClient.js';
import { runSmartMcpAgent } from './smartAgent.js';

export async function runGenieAgent(
  user: User,
  bearerToken: string,
  history: ChatMessage[],
  userMessage: string,
  options: { mcpUrl?: string; callbacks?: AgentCallbacks } = {},
): Promise<AgentRunResult> {
  const session = await UserMcpSession.connect(bearerToken, {
    mcpUrl: options.mcpUrl,
  });

  try {
    const llmConfig = detectLLMConfig();
    if (llmConfig.provider !== 'fallback' && llmConfig.apiKey) {
      try {
        return await runLlmAgent(llmConfig, user, session, history, userMessage, options.callbacks);
      } catch (err) {
        console.warn(`[Genie] LLM provider ${llmConfig.provider} failed, falling back to built-in MCP planner:`, err);
      }
    }
    return await runSmartMcpAgent(user, session, history, userMessage, options.callbacks);
  } finally {
    await session.close();
  }
}
