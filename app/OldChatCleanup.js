'use client';

import { useEffect } from 'react';

// Hallie's chat used to run on this website. It is only in the TJB app now, so what it left in a
// visitor's browser (the chat text and the downloaded AI model, up to a few GB) is removed.
export default function OldChatCleanup() {
  useEffect(() => {
    try {
      for (const k of ['hallie:chat:v1', 'hallie:model-ok', 'hallie:model-boot']) localStorage.removeItem(k);
      sessionStorage.removeItem('hallie:open');
    } catch { /* storage blocked */ }
    (async () => {
      const names = await globalThis.caches?.keys() ?? [];
      await Promise.all(names.filter((n) => n.startsWith('webllm/')).map((n) => caches.delete(n)));
      const root = await navigator.storage?.getDirectory?.();
      await root?.removeEntry('cache', { recursive: true });
    })().catch(() => { /* nothing there */ });
  }, []);
  return null;
}
