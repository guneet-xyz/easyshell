import type http from "node:http"

export function listenRunnerServer(
  server: http.Server,
  port: number,
  host: string | undefined,
  onListening: () => void,
): http.Server {
  return host
    ? server.listen(port, host, onListening)
    : server.listen(port, onListening)
}
