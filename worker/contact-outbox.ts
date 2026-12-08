import { sendContactEmail, type ContactSubmission } from "./contact";

const CRM = 1, OWNER = 2, REPLY = 4;
const MINUTE = 60_000;
const CLEANUP_AGE = 7 * 24 * 60 * MINUTE;
// Resend keeps idempotency keys for 24 hours. Stop within that window after an ambiguous send.
const EMAIL_RETRY_AGE = 23 * 60 * MINUTE;

export interface ContactCrm {
  receive(input: ContactSubmission & { id: string; receivedAt: string }): Promise<boolean>;
}
type OutboxEnv = { DB: D1Database; RESEND_API_KEY?: string; CRM?: ContactCrm };
type OutboxRow = { payload: string; created_at: number; attempts: number; pending: number };

export async function queueContact(db: D1Database, id: string, submission: ContactSubmission, notifyTo: string, syncCrm: boolean) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(submission)));
  const fingerprint = Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
  const now = Date.now();
  const row = await db.prepare(`INSERT INTO contact_outbox (id, fingerprint, payload, created_at, next_attempt, pending)
    VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING RETURNING id`)
    .bind(id, fingerprint, JSON.stringify({ submission, notifyTo }), now, now, (syncCrm ? CRM : 0) | OWNER | REPLY)
    .first<{ id: string }>();
  if (row) return true;
  return (await db.prepare("SELECT fingerprint FROM contact_outbox WHERE id = ?").bind(id).first<string>("fingerprint")) === fingerprint;
}

async function deliverContact(env: OutboxEnv, id: string) {
  const now = Date.now();
  const row = await env.DB.prepare(`UPDATE contact_outbox SET next_attempt = ?, attempts = attempts + 1
    WHERE id = ? AND pending != 0 AND next_attempt <= ? RETURNING payload, created_at, attempts, pending`)
    .bind(now + 5 * MINUTE, id, now).first<OutboxRow>();
  if (!row) return;

  const { submission, notifyTo } = JSON.parse(row.payload) as { submission: ContactSubmission; notifyTo: string };
  const jobs = [
    { flag: CRM, kind: "crm", run: async () => {
      if (!await env.CRM?.receive({ ...submission, id, receivedAt: new Date(row.created_at).toISOString() })) throw new Error("crm_rejected");
    } },
    ...([ [OWNER, "owner"], [REPLY, "reply"] ] as const).map(([flag, kind]) => ({ flag, kind, run: async () => {
      if (now - row.created_at >= EMAIL_RETRY_AGE) {
        console.error(JSON.stringify({ event: "contact_email_retry_expired", id, kind }));
        return;
      }
      if (!env.RESEND_API_KEY) throw new Error("resend_not_configured");
      await sendContactEmail(env.RESEND_API_KEY, notifyTo, submission, id, kind);
    } })),
  ];
  const completed = await Promise.all(jobs.filter(({ flag }) => row.pending & flag).map(async ({ flag, kind, run }) => {
    try {
      await run();
      return flag;
    } catch {
      console.warn(JSON.stringify({ event: "contact_delivery_pending", id, kind, attempt: row.attempts }));
      return 0;
    }
  }));
  const pending = row.pending & ~completed.reduce((flags, flag) => flags | flag, 0);
  const nextAttempt = Date.now() + MINUTE * Math.min(2 ** (row.attempts - 1), 15);
  await env.DB.prepare(`UPDATE contact_outbox SET pending = ?, next_attempt = ?, payload = CASE WHEN ? = 0 THEN NULL ELSE payload END
    WHERE id = ? AND attempts = ?`).bind(pending, nextAttempt, pending, id, row.attempts).run();
}

export async function processContactOutbox(env: OutboxEnv, id?: string) {
  if (id) return deliverContact(env, id);
  const { results } = await env.DB.prepare(`SELECT id FROM contact_outbox WHERE pending != 0 AND next_attempt <= ?
    ORDER BY next_attempt, id LIMIT 12`).bind(Date.now()).all<{ id: string }>();
  for (let offset = 0; offset < results.length; offset += 2) {
    await Promise.all(results.slice(offset, offset + 2).map((row) => deliverContact(env, row.id)));
  }
  await env.DB.prepare("DELETE FROM contact_outbox WHERE pending = 0 AND created_at < ?").bind(Date.now() - CLEANUP_AGE).run();
}
