import type { Response } from "express";

const clients = new Set<Response>();

export function addSSEClient(res: Response) {
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.write("data: {\"type\":\"connected\"}\n\n");
  clients.add(res);

  res.on("close", () => {
    clients.delete(res);
  });
}

export function broadcast(type: string, payload?: Record<string, unknown>) {
  const data = JSON.stringify({ type, ...payload });
  const message = `data: ${data}\n\n`;
  for (const client of clients) {
    try {
      client.write(message);
    } catch {
      clients.delete(client);
    }
  }
}
