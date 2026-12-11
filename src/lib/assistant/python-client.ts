import { getPythonServiceBaseUrl } from '@/lib/customer/python-client';

export const RelatedType = {
  HOME: 'home',
  CONTENT: 'content',
} as const;

export interface AssistantSession {
  id: string;
  userId?: string;
  relatedType?: string;
  relatedId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AssistantMessage {
  id: string;
  sessionId: string;
  role: 'user' | 'assistant';
  content: string;
  reasoning?: string;
  /** chat(空) | context | content_patch */
  kind?: string | null;
  createdAt: string;
}

function baseUrl(): string {
  return getPythonServiceBaseUrl();
}

export async function getAssistantSessions(
  relatedType?: string,
  relatedId?: string,
): Promise<AssistantSession[]> {
  const params = new URLSearchParams();
  if (relatedType) params.set('relatedType', relatedType);
  if (relatedId) params.set('relatedId', relatedId);
  const qs = params.toString();
  const res = await fetch(`${baseUrl()}/api/assistant/sessions${qs ? '?' + qs : ''}`);
  if (!res.ok) throw new Error(`Failed to fetch sessions: ${res.statusText}`);
  return res.json();
}

export async function createAssistantSession(params?: {
  userId?: string;
  relatedType?: string;
  relatedId?: string;
}): Promise<AssistantSession> {
  const res = await fetch(`${baseUrl()}/api/assistant/sessions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params ?? {}),
  });
  if (!res.ok) throw new Error(`Failed to create session: ${res.statusText}`);
  return res.json();
}

export async function getAssistantMessages(sessionId: string): Promise<AssistantMessage[]> {
  const res = await fetch(`${baseUrl()}/api/assistant/sessions/${encodeURIComponent(sessionId)}/messages`);
  if (!res.ok) throw new Error(`Failed to fetch messages: ${res.statusText}`);
  return res.json();
}

export async function saveAssistantMessage(
  sessionId: string,
  msg: { id: string; role: string; content: string; reasoning?: string; kind?: string | null },
): Promise<AssistantMessage | null> {
  const res = await fetch(`${baseUrl()}/api/assistant/sessions/${encodeURIComponent(sessionId)}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(msg),
  });
  if (!res.ok) throw new Error(`Failed to save message: ${res.statusText}`);
  const data = await res.json();
  return data ?? null; // null means duplicate (idempotent)
}
