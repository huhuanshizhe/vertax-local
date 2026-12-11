import { getApiBaseUrl } from '@/lib/api-base';

const DEFAULT_DECISION_CENTER_MODEL = 'qwen3.5-plus';

export function getPythonServiceBaseUrl(): string {
  return getApiBaseUrl() || 'http://127.0.0.1:18900';
}

export function getOpenAIAgentChatUrl(): string {
  return `${getPythonServiceBaseUrl()}/api/chat/openai/v1/chat/completions`;
}

export function getDecisionCenterAssistantModel(): string {
  const configured = import.meta.env.NEXT_PUBLIC_DECISION_CENTER_ASSISTANT_MODEL;
  if (configured && configured.trim()) {
    return configured.trim();
  }

  return DEFAULT_DECISION_CENTER_MODEL;
}
