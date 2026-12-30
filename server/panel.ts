import type { PanelSettings, WebsiteAnalytics } from "./config";
import type { Db } from "./db";
import { firstDay, funnelOf, windows, type Step, type Window } from "./funnel";
import { messageOf, type Log } from "./paidTime";

// Writes the sales funnel's totals to Google Cloud Monitoring, which draws the owners' panel
// (docs/designs/sales-funnel.md). Only totals leave; nothing here can stop the server.

const metadata = "http://metadata.google.internal/computeMetadata/v1";
const cloudflare = "https://api.cloudflare.com/client/v4/graphql";
const limit = 10_000;
const everyMs = 60 * 60 * 1000;

type Fetch = typeof fetch;

interface Total {
  readonly step: Step | "visited-site";
  readonly window: Window;
  readonly total: number;
}

async function answered(from: string, response: Response): Promise<Response> {
  if (!response.ok) throw new Error(`${from} answered ${response.status}`);
  return response;
}

/** The value at `path` in `value`, or undefined where there is none. */
const at = (value: unknown, ...path: readonly (string | number)[]): unknown =>
  path.reduce<unknown>((inside, key) => (typeof inside === "object" && inside !== null ? Reflect.get(inside, key) : undefined), value);

/** The website's visits since `first`, bots left out, from Cloudflare Web Analytics. */
async function visitsSince(first: string, { accountId, siteTag, token }: WebsiteAnalytics, ask: Fetch): Promise<number> {
  const query = `{ viewer { accounts(filter: { accountTag: "${accountId}" }) { rumPageloadEventsAdaptiveGroups(limit: 1, filter: { siteTag: "${siteTag}", date_geq: "${first}", bot: 0 }) { sum { visits } } } } }`;
  const response = await answered(
    "Cloudflare",
    await ask(cloudflare, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ query }), signal: AbortSignal.timeout(limit) }),
  );
  const answer: unknown = await response.json();
  // GraphQL answers 200 to a query it refuses, with the reason in `errors`.
  const refusal = at(answer, "errors", 0, "message");
  if (typeof refusal === "string") throw new Error(`Cloudflare refused: ${refusal}`);
  const groups = at(answer, "data", "viewer", "accounts", 0, "rumPageloadEventsAdaptiveGroups");
  if (!Array.isArray(groups)) throw new Error("Cloudflare's answer has no visits");
  if (groups.length === 0) return 0;
  const visits = at(groups, 0, "sum", "visits");
  if (typeof visits !== "number") throw new Error("Cloudflare's answer has no visits");
  return visits;
}

async function writeTotals(totals: readonly Total[], now: number, ask: Fetch): Promise<void> {
  const own = async (path: string) => answered("The metadata address", await ask(`${metadata}/${path}`, { headers: { "Metadata-Flavor": "Google" }, signal: AbortSignal.timeout(limit) }));
  const project = await (await own("project/project-id")).text();
  const token = at(await (await own("instance/service-accounts/default/token")).json(), "access_token");
  if (typeof token !== "string") throw new Error("The metadata address gave no token");
  const timeSeries = totals.map(({ step, window, total }) => ({
    metric: { type: "custom.googleapis.com/funnel/total", labels: { step, window: `${window}d` } },
    resource: { type: "global", labels: { project_id: project } },
    points: [{ interval: { endTime: new Date(now * 1000).toISOString() }, value: { int64Value: String(total) } }],
  }));
  await answered(
    "Monitoring",
    await ask(`https://monitoring.googleapis.com/v3/projects/${project}/timeSeries`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ timeSeries }),
      signal: AbortSignal.timeout(limit),
    }),
  );
}

/** Writes every step's totals once. Without Cloudflare's answer the website's visits are left out, and the rest is written. */
export async function reportFunnel(db: Db, { website }: PanelSettings, now: number, log: Log, ask: Fetch = fetch): Promise<void> {
  const totals: Total[] = windows.flatMap((window) => funnelOf(db, window, now).map((step) => ({ ...step, window })));
  if (website !== undefined) {
    try {
      const visits = await Promise.all(windows.map(async (window) => ({ step: "visited-site" as const, window, total: await visitsSince(firstDay(window, now), website, ask) })));
      totals.push(...visits);
    } catch (error) {
      log(`${new Date().toISOString()} panel: no website visits: ${messageOf(error)}`);
    }
  }
  await writeTotals(totals, now, ask);
}

/** Reports now and each hour; the answer stops it. */
export function startReporting(db: Db, settings: PanelSettings, now: () => number, log: Log): () => void {
  const report = () => void reportFunnel(db, settings, now(), log).catch((error: unknown) => log(`${new Date().toISOString()} panel: not written: ${messageOf(error)}`));
  report();
  const every = setInterval(report, everyMs);
  return () => clearInterval(every);
}
