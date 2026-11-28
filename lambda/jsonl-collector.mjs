// Shared JSON-lines stdout collector (dev tooling, not shipped).
// Buffers arbitrary stream chunks; a JSON record split across chunks is
// emitted only once its terminating newline arrives; a final unterminated
// line is emitted on flush(). Only lines whose trimmed text starts with
// '{' are collected. Exactly one `data` listener should feed each instance.
export function createJsonlCollector(onLine) {
  let buf = '';
  return {
    push(chunk) {
      buf += String(chunk);
      const parts = buf.split('\n');
      buf = parts.pop();
      for (const line of parts) {
        const t = line.trim();
        if (t.startsWith('{') && onLine) onLine(t);
      }
    },
    flush() {
      const t = buf.trim();
      if (t.startsWith('{') && onLine) onLine(t);
      buf = '';
    },
  };
}
