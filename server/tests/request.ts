import http from "http";
import type { Express } from "express";
import type { AddressInfo } from "net";

type Res = { status: number; body: any; headers: http.IncomingHttpHeaders };

function listen(app: Express): Promise<{ server: http.Server; base: string }> {
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as AddressInfo;
      resolve({ server, base: `http://127.0.0.1:${port}` });
    });
  });
}

export default function request(app: Express) {
  const state: { method: string; path: string; token?: string; json?: unknown } = {
    method: "GET",
    path: "/",
  };
  const api = {
    get(path: string) {
      state.method = "GET";
      state.path = path;
      return api;
    },
    post(path: string) {
      state.method = "POST";
      state.path = path;
      return api;
    },
    put(path: string) {
      state.method = "PUT";
      state.path = path;
      return api;
    },
    patch(path: string) {
      state.method = "PATCH";
      state.path = path;
      return api;
    },
    /** 无请求体的 DELETE；有 JSON 体时再链式 send。 */
    delete(path: string) {
      state.method = "DELETE";
      state.path = path;
      return api;
    },
    auth(token: string) {
      state.token = token;
      return api;
    },
    send(json: unknown) {
      state.json = json;
      return api.then();
    },
    then(resolve?: (r: Res) => void, reject?: (e: unknown) => void) {
      return (async () => {
        const { server, base } = await listen(app);
        try {
          const headers: Record<string, string> = {};
          if (state.token) headers.Authorization = `Bearer ${state.token}`;
          let body: string | undefined;
          if (state.json !== undefined) {
            headers["Content-Type"] = "application/json";
            body = JSON.stringify(state.json);
          }
          const resp = await fetch(`${base}${state.path}`, {
            method: state.method,
            headers,
            body,
          });
          const text = await resp.text();
          let parsed: unknown = {};
          try {
            parsed = text ? JSON.parse(text) : {};
          } catch {
            parsed = { raw: text };
          }
          const out: Res = { status: resp.status, body: parsed, headers: Object.fromEntries(resp.headers) };
          resolve?.(out);
          return out;
        } finally {
          await new Promise<void>((r) => server.close(() => r()));
        }
      })().catch((e) => {
        reject?.(e);
        throw e;
      });
    },
  };
  return api;
}
