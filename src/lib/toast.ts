// Global toast store (ported from the design's window.toast pattern).
import type { ReactNode } from "react";

export type ToastKind = "success" | "info" | "warn" | "error";

export interface ToastItem {
  id: number;
  kind: ToastKind;
  title: ReactNode;
  sub?: ReactNode;
  timeout: number;
}

let seq = 0;
const queue: ToastItem[] = [];
const listeners = new Set<(items: ToastItem[]) => void>();

function emit() {
  const snapshot = [...queue];
  listeners.forEach((fn) => fn(snapshot));
}

function push(payload: Partial<ToastItem> & { title: ReactNode }) {
  const t: ToastItem = { id: ++seq, kind: "info", timeout: 3500, ...payload };
  queue.push(t);
  emit();
  setTimeout(() => removeToast(t.id), t.timeout);
}

export function removeToast(id: number) {
  const i = queue.findIndex((t) => t.id === id);
  if (i >= 0) queue.splice(i, 1);
  emit();
}

export function subscribeToasts(fn: (items: ToastItem[]) => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export const toast = {
  success: (title: ReactNode, sub?: ReactNode) => push({ kind: "success", title, sub }),
  info: (title: ReactNode, sub?: ReactNode) => push({ kind: "info", title, sub }),
  warn: (title: ReactNode, sub?: ReactNode) => push({ kind: "warn", title, sub }),
  error: (title: ReactNode, sub?: ReactNode) => push({ kind: "error", title, sub, timeout: 5000 }),
};
