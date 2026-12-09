import { readFileSync } from "node:fs";
import { z } from "zod";

const LEADING_SLASH = /^\//u;
const TRAILING_SLASH = /\/$/u;

export const LIVE_DATABASE_ACKNOWLEDGEMENT =
  "I_ACKNOWLEDGE_LIVE_MUTATION" as const;

const manifestSchema = z
  .object({
    active: z.literal(true),
    candidateSha: z.string().regex(/^[0-9a-f]{7,40}$/u),
    consumerIsolation: z
      .object({
        activeApps: z.literal(0),
        archivedApps: z.literal(0),
        environmentId: z.string().min(1),
        environmentType: z.enum(["BRANCH", "PRODUCTION"]).optional(),
        kind: z.literal("unregistered-inngest-environment"),
        observedAt: z.string().datetime(),
        pausedRuns: z.literal(0),
        pendingRuns: z.literal(0),
        runningRuns: z.literal(0),
      })
      .optional(),
    durableManifestConfirmed: z.literal(true),
    mode: z.literal("database-fixture").optional(),
    namespace: z.string().regex(/^release:run:[0-9a-f-]{36}$/u),
    owned: z.object({
      accountIds: z.array(z.string()).default([]),
      globalKeys: z.array(z.string()).default([]),
      organisationIds: z.array(z.string().uuid()).default([]),
    }),
    pausedConsumers: z.record(z.string(), z.boolean()).default({}),
    pauseWindow: z
      .object({
        currentlyPaused: z.array(z.string()),
        drainedAt: z.string().datetime(),
        establishedAt: z.string().datetime(),
      })
      .optional(),
    restoreEvidence: z.object({
      observedAt: z.string().datetime(),
      reference: z.string().min(1),
    }),
    runId: z.string().uuid(),
    target: z.object({
      branchId: z.string().min(1),
      database: z.string().min(1),
      endpointId: z.string().min(1),
      hostname: z.string().min(1),
      projectId: z.string().min(1),
      role: z.string().min(1),
    }),
    version: z.literal(1),
  })
  .refine(
    (manifest) =>
      manifest.consumerIsolation?.environmentType !== "BRANCH" ||
      manifest.mode === "database-fixture",
    {
      message: "Branch consumer isolation requires database-fixture mode",
      path: ["consumerIsolation", "environmentType"],
    }
  );

export type ReleaseManifest = z.infer<typeof manifestSchema>;

export interface DatabaseIdentity {
  database: string;
  hostname: string;
  role: string;
}

export const parseReleaseManifest = (value: unknown): ReleaseManifest =>
  manifestSchema.parse(value);

const REQUIRED_CONSUMERS = [
  "rebuild-feed-cache",
  "reconcile-feed-publications",
  "reconcile-xero-approval-state",
  "recount-usage",
  "schedule-xero-syncs",
  "send-notification-emails",
  "sync-xero-leave-balances",
  "sync-xero-leave-records",
  "sync-xero-people",
] as const;

export const parseDatabaseIdentity = (value: string): DatabaseIdentity => {
  const url = new URL(value);
  const database = decodeURIComponent(url.pathname.replace(LEADING_SLASH, ""));
  const role = decodeURIComponent(url.username);
  if (!(url.hostname && database && role)) {
    throw new Error("Database URL does not contain a host, database and role");
  }
  return { database, hostname: url.hostname, role };
};

export const readReleaseManifest = (path: string): ReleaseManifest => {
  const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
  return parseReleaseManifest(parsed);
};

export const assertLiveDatabaseAuthority = (input: {
  acknowledgement?: string;
  databaseUrl?: string;
  manifestPath?: string;
  runId?: string;
}): ReleaseManifest => {
  if (input.acknowledgement !== LIVE_DATABASE_ACKNOWLEDGEMENT) {
    throw new Error("Live database acknowledgement is missing");
  }
  if (!(input.databaseUrl && input.manifestPath && input.runId)) {
    throw new Error("Live database identity and manifest inputs are required");
  }
  const manifest = readReleaseManifest(input.manifestPath);
  if (manifest.runId !== input.runId) {
    throw new Error("Release run ID does not match the protected manifest");
  }
  if (manifest.namespace !== `release:run:${manifest.runId}`) {
    throw new Error("Release manifest namespace does not match its run ID");
  }
  if (manifest.consumerIsolation) {
    if (
      manifest.pauseWindow ||
      Object.keys(manifest.pausedConsumers).length > 0
    ) {
      throw new Error(
        "Unregistered consumer evidence cannot claim a pause window"
      );
    }
  } else {
    const { pauseWindow } = manifest;
    if (!pauseWindow) {
      throw new Error("Protected manifest requires a consumer pause window");
    }
    if (
      REQUIRED_CONSUMERS.some(
        (consumer) => !(consumer in manifest.pausedConsumers)
      )
    ) {
      throw new Error(
        "Protected manifest does not inventory every registered consumer"
      );
    }
    if (
      REQUIRED_CONSUMERS.some(
        (consumer) => !pauseWindow.currentlyPaused.includes(consumer)
      )
    ) {
      throw new Error(
        "Protected manifest does not prove every consumer is paused"
      );
    }
    if (new Date(pauseWindow.drainedAt) < new Date(pauseWindow.establishedAt)) {
      throw new Error(
        "Protected manifest drain evidence predates the pause window"
      );
    }
  }
  const identity = parseDatabaseIdentity(input.databaseUrl);
  if (
    identity.database !== manifest.target.database ||
    identity.role !== manifest.target.role ||
    identity.hostname !== manifest.target.hostname
  ) {
    throw new Error("Configured database does not match the protected target");
  }
  return manifest;
};

export const persistDurableManifest = async (
  manifest: ReleaseManifest,
  input: { url?: string; token?: string }
): Promise<void> => {
  if (!(input.url && input.token)) {
    throw new Error("Durable manifest KV configuration is required");
  }
  const response = await fetch(input.url.replace(TRAILING_SLASH, ""), {
    body: JSON.stringify([
      "SET",
      manifest.namespace,
      JSON.stringify(manifest),
      "NX",
    ]),
    headers: {
      Authorization: `Bearer ${input.token}`,
      "Content-Type": "application/json",
    },
    method: "POST",
  });
  if (!response.ok) {
    throw new Error("Durable manifest persistence failed");
  }
  const envelope = z
    .object({ result: z.string().nullable() })
    .parse(await response.json());
  if (envelope.result !== "OK") {
    throw new Error("Durable manifest namespace already exists");
  }
  await assertDurableManifestReadBack(manifest, input);
};

export const assertDurableManifestReadBack = async (
  manifest: ReleaseManifest,
  input: { url?: string; token?: string }
): Promise<void> => {
  if (!(input.url && input.token)) {
    throw new Error("Durable manifest KV configuration is required");
  }
  const response = await fetch(
    `${input.url.replace(TRAILING_SLASH, "")}/get/${encodeURIComponent(manifest.namespace)}`,
    { headers: { Authorization: `Bearer ${input.token}` } }
  );
  if (!response.ok) {
    throw new Error("Durable manifest read-back failed");
  }
  const body: unknown = await response.json();
  const envelope = z.object({ result: z.string().nullable() }).parse(body);
  if (!envelope.result) {
    throw new Error("Durable manifest is missing");
  }
  const durable = manifestSchema.parse(JSON.parse(envelope.result));
  if (JSON.stringify(durable) !== JSON.stringify(manifest)) {
    throw new Error("Durable manifest does not match the local protected copy");
  }
};

export const assertDatabaseConnectionAllowed = (): void => {
  if (process.env.NODE_ENV !== "test") {
    return;
  }
  const manifest = assertLiveDatabaseAuthority({
    acknowledgement: process.env.ALLOW_LIVE_DATABASE_TESTS,
    databaseUrl: process.env.DATABASE_URL,
    manifestPath: process.env.TC_RELEASE_MANIFEST,
    runId: process.env.TC_RELEASE_RUN_ID,
  });
  if (
    manifest.consumerIsolation &&
    process.env.TC_RELEASE_CONSUMERS_VERIFIED !== manifest.runId
  ) {
    throw new Error(
      "Database access requires live consumer isolation verification"
    );
  }
  if (
    process.env.TC_RELEASE_DURABLE_VERIFIED !== manifest.runId ||
    process.env.TC_RELEASE_ACTIVE_RUN_VERIFIED !== manifest.runId
  ) {
    throw new Error(
      "Database access requires durable-manifest and active-run verification from the guarded runner"
    );
  }
};
