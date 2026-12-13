import { isIP } from "node:net";
import { getConnInfo } from "@hono/node-server/conninfo";
import type { Context } from "hono";

/**
 * The browser's IP address, which Auth0 counts its limits by: the last entry of `header` when a
 * proxy the host trusts sets it, otherwise the connection's own address. Undefined when that is not
 * an IP address, or when there is no connection, as in a route test.
 */
export function clientIp(c: Context, header: string | undefined): string | undefined {
  const address = header === undefined ? connectionAddress(c) : c.req.header(header)?.split(",").at(-1)?.trim();
  // Node names an IPv4 peer of a dual-stack socket as an IPv6 address.
  const plain = address?.replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/, "");
  return plain !== undefined && isIP(plain) !== 0 ? plain : undefined;
}

function connectionAddress(c: Context): string | undefined {
  try {
    return getConnInfo(c).remote.address;
  } catch {
    return undefined;
  }
}
