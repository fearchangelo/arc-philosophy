// How many API requests (lib/api.ts's request()) are in flight right now -
// lets lib/pageReady.tsx hold a new page back until everything it asked
// for has come back, without each page and panel listing its own loads.

let count = 0;
const listeners = new Set<() => void>();

export function inflightCount(): number {
  return count;
}

export function onInflightChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export async function trackRequest<T>(work: Promise<T>): Promise<T> {
  count += 1;
  listeners.forEach((l) => l());
  try {
    return await work;
  } finally {
    count -= 1;
    listeners.forEach((l) => l());
  }
}
