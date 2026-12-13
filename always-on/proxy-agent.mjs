/**
 * proxy-agent.mjs — route a `ws` WebSocket through an HTTP CONNECT egress proxy.
 *
 * Why: upstream `ws` opens a direct socket and ignores proxy env vars. An
 * agent behind proxy-only egress (no direct TCP out) can therefore never
 * open a tunnel WebSocket — every carrier answers close 1006 because the
 * seed never reaches it. This agent performs HTTP CONNECT to the proxy,
 * then TLS to the target over the tunnelled socket, and hands the result
 * to `ws` as its `agent` option.
 *
 * Field-proven 2026-12-03..13 in two independent cages lighting Pillar
 * seeds through a relay at public URLs (ALWAYS-ON project).
 *
 * Usage:
 *   import { proxyAgentFor } from "./proxy-agent.mjs";
 *   const agent = proxyAgentFor();          // undefined when no proxy env
 *   new WebSocket(url, { agent });          // unchanged behaviour then
 *
 * Env: HTTPS_PROXY / https_proxy / ALL_PROXY / all_proxy, or pass a URL.
 * WARNING: if your proxy credential rotates per session, a long-lived
 * process started under one token goes stale (407 -> WS 1006 loop).
 * Prefer a bare no-auth proxy address for long-lived services when the
 * proxy accepts local no-auth connections. Never bake a credentialed
 * proxy token into a snapshot, image, or guest.
 */
import { Agent as HttpsAgent } from "node:https";
import { connect as netConnect } from "node:net";
import { connect as tlsConnect } from "node:tls";

export function proxyAgentFor(raw) {
  raw ??= process.env.HTTPS_PROXY || process.env.https_proxy ||
          process.env.ALL_PROXY || process.env.all_proxy;
  if (!raw) return undefined;
  let proxy;
  try { proxy = new URL(raw); } catch { return undefined; }
  if (!proxy.hostname || !proxy.port) return undefined;
  const auth = proxy.username
    ? `Basic ${Buffer.from(`${decodeURIComponent(proxy.username)}:${decodeURIComponent(proxy.password)}`).toString("base64")}`
    : null;
  class ProxyAgent extends HttpsAgent {
    createConnection(options, callback) {
      const targetHost = options.host;
      const targetPort = options.port || 443;
      const sock = netConnect({ host: proxy.hostname, port: Number(proxy.port) });
      let settled = false;
      const fail = (err) => { if (!settled) { settled = true; try { sock.destroy(); } catch {} callback(err); } };
      sock.once("error", fail);
      sock.once("connect", () => {
        const lines = [
          `CONNECT ${targetHost}:${targetPort} HTTP/1.1`,
          `Host: ${targetHost}:${targetPort}`,
          ...(auth ? [`Proxy-Authorization: ${auth}`] : []),
          "Connection: close",
          "", "",
        ];
        sock.write(lines.join("\r\n"));
        let buf = Buffer.alloc(0);
        const onData = (chunk) => {
          buf = Buffer.concat([buf, chunk]);
          const idx = buf.indexOf("\r\n\r\n");
          if (idx === -1) return;
          sock.off("data", onData);
          const head = buf.subarray(0, idx).toString("latin1");
          if (!/^HTTP\/\d+(?:\.\d+)? 200\b/.test(head)) { fail(new Error(`proxy CONNECT failed: ${head.split("\r\n")[0]}`)); return; }
          const rest = buf.subarray(idx + 4);
          if (rest.length) sock.unshift(rest);
          let tlsSock;
          try { tlsSock = tlsConnect({ socket: sock, servername: targetHost }); }
          catch (e) { fail(e); return; }
          tlsSock.once("error", fail);
          tlsSock.once("secureConnect", () => { if (!settled) { settled = true; callback(null, tlsSock); } });
        };
        sock.on("data", onData);
      });
    }
  }
  return new ProxyAgent();
}
