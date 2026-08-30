-- key_hash stores the 63-bit consistent-hash position of each key.
-- Migration uses range queries on this column (idx_kv_hash) to find keys
-- whose ownership changed — without scanning the full table or recomputing
-- hashes in application memory. That index is the reason this column exists.

CREATE TABLE kv (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  key_hash   BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_kv_hash ON kv (key_hash);
