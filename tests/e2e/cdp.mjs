// Minimal Chrome DevTools Protocol client for the fixture end-to-end checks.
export async function connect(port = 9333, match = "8765") {
  const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const t = list.find((x) => x.type === "page" && x.url.includes(match));
  if (!t) throw new Error("no matching page");
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  let id = 0;
  const pending = new Map();
  ws.onmessage = (m) => {
    const r = JSON.parse(m.data);
    if (r.id && pending.has(r.id)) { pending.get(r.id)(r); pending.delete(r.id); }
  };
  await new Promise((r) => (ws.onopen = r));
  const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || "eval error");
    return r.result?.result?.value;
  };
  return { ws, send, ev, close: () => ws.close() };
}
