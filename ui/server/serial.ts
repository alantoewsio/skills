// Work queued under one key runs one after another, in the order it was
// queued; work under other keys runs alongside. A key's queue is forgotten
// once it is empty, so keys come and go freely.
export type SerialPerKey = {
  // Queues `work` under `key`; it starts when everything queued before it
  // there has settled, whether that succeeded or failed.
  run: <T>(key: string, work: () => Promise<T>) => Promise<T>
  // Settles when everything queued under `key` so far has.
  idle: (key: string) => Promise<void>
  // Settles when everything queued under every key so far has.
  allIdle: () => Promise<void>
}

export const serialPerKey = (): SerialPerKey => {
  const queues = new Map<string, Promise<unknown>>()

  return {
    run: <T>(key: string, work: () => Promise<T>): Promise<T> => {
      const mine = (queues.get(key) ?? Promise.resolve()).then(work)
      const settled = mine.then(
        () => undefined,
        () => undefined,
      )

      queues.set(key, settled)
      void settled.then(() => queues.get(key) === settled && queues.delete(key))

      return mine
    },
    idle: async key => {
      await queues.get(key)
    },
    allIdle: async () => {
      await Promise.allSettled([...queues.values()])
    },
  }
}
