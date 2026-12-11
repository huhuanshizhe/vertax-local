import { useEffect, useRef } from 'react';


type UseEventSourceOptions<T> = {
  url: string;
  enabled?: boolean;
  parseMessage?: (raw: string) => T;
  onMessage: (payload: T) => void;
};


export function useEventSource<T>({
  url,
  enabled = true,
  parseMessage,
  onMessage,
}: UseEventSourceOptions<T>) {
  const onMessageRef = useRef(onMessage);
  const parseMessageRef = useRef(parseMessage);

  useEffect(() => {
    onMessageRef.current = onMessage;
    parseMessageRef.current = parseMessage;
  }, [onMessage, parseMessage]);

  useEffect(() => {
    if (!enabled) {
      return;
    }

    const eventSource = new EventSource(url);
    eventSource.onmessage = (event) => {
      try {
        const payload = parseMessageRef.current
          ? parseMessageRef.current(event.data)
          : (JSON.parse(event.data) as T);
        onMessageRef.current(payload);
      } catch {
        // Ignore malformed SSE messages and keep the connection alive.
      }
    };

    return () => {
      eventSource.close();
    };
  }, [enabled, url]);
}