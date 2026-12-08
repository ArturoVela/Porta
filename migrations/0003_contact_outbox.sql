CREATE TABLE contact_outbox (
  id TEXT PRIMARY KEY,
  fingerprint TEXT NOT NULL,
  payload TEXT,
  created_at INTEGER NOT NULL,
  next_attempt INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  pending INTEGER NOT NULL
);

CREATE INDEX contact_outbox_ready ON contact_outbox (next_attempt, id) WHERE pending != 0;
CREATE INDEX contact_outbox_receipts ON contact_outbox (created_at) WHERE pending = 0;
