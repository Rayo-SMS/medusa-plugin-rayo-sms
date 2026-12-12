import { once } from "node:events";
import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";

interface RecordedRequest {
  method: string | undefined;
  url: string | undefined;
  headers: IncomingHttpHeaders;
  body: Record<string, unknown>;
}

interface Answer {
  status: number;
  body: unknown;
}

export const ACCEPTED: Answer = {
  status: 200,
  body: {
    result: {
      username: "shop",
      resultCode: "1",
      resultDescription: "SUCCESS",
      clientRequestId: null,
      smsServerRequestId: "sms-request-1",
      smsRequestScheduleId: null,
    },
  },
};

/** A local stand-in for the Rayo SMS API, so that tests never send an SMS. */
export async function startFakeApi() {
  const requests: RecordedRequest[] = [];
  let answer: Answer | "hang up" = ACCEPTED;

  const server = createServer((request, response) => {
    let text = "";
    request.on("data", (chunk: Buffer) => (text += chunk.toString()));
    request.on("end", () => {
      requests.push({
        method: request.method,
        url: request.url,
        headers: request.headers,
        body: JSON.parse(text) as Record<string, unknown>,
      });
      if (answer === "hang up") {
        request.socket.destroy();
        return;
      }
      response.writeHead(answer.status, { "Content-Type": "application/json" });
      response.end(typeof answer.body === "string" ? answer.body : JSON.stringify(answer.body));
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  return {
    baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    requests,
    answerWith(next: Answer | "hang up") {
      answer = next;
    },
    reset() {
      requests.length = 0;
      answer = ACCEPTED;
    },
    async close() {
      server.closeAllConnections();
      server.close();
      await once(server, "close");
    },
  };
}
