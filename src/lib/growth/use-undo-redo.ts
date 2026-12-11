import { useCallback, useState } from "react";

interface HistoryState {
  stack: string[];
  index: number;
}

export function useUndoRedo(initial: string) {
  const [state, setState] = useState<HistoryState>({
    stack: [initial],
    index: 0,
  });

  const value = state.stack[state.index] ?? initial;
  const canUndo = state.index > 0;
  const canRedo = state.index < state.stack.length - 1;

  const reset = useCallback((next: string) => {
    setState({ stack: [next], index: 0 });
  }, []);

  const commit = useCallback((next: string) => {
    setState(({ stack, index }) => {
      if (stack[index] === next) return { stack, index };
      const newStack = [...stack.slice(0, index + 1), next];
      return { stack: newStack, index: newStack.length - 1 };
    });
  }, []);

  const undo = useCallback(() => {
    setState(({ stack, index }) => {
      if (index <= 0) return { stack, index };
      return { stack, index: index - 1 };
    });
  }, []);

  const redo = useCallback(() => {
    setState(({ stack, index }) => {
      if (index >= stack.length - 1) return { stack, index };
      return { stack, index: index + 1 };
    });
  }, []);

  return { value, commit, undo, redo, reset, canUndo, canRedo };
}
