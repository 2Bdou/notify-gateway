export function connect(): never {
  throw new Error("cloudflare:sockets is only available inside a Worker");
}
