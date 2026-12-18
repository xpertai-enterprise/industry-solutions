// A file is already confined to one trusted installation scope. The entity and book
// are still required on every key, including foreign keys and command receipts.
const tables = [
  'book_snapshot',
  'receipt',
  'period',
  'account',
  'closed_account',
  'opening_line',
  'voucher',
  'approval',
  'journal_line'
] as const

const immutable = tables
  .flatMap((name) =>
    ['UPDATE', 'DELETE'].map(
      (operation) => `
  CREATE TRIGGER IF NOT EXISTS plugin_finance_${name}_no_${operation}
  BEFORE ${operation} ON plugin_finance_${name}
  BEGIN SELECT RAISE(ABORT, 'Finance facts are append-only'); END;
`
    )
  )
  .join('\n')

export const schema = `
CREATE TABLE IF NOT EXISTS plugin_finance_book_snapshot (
  entity_id TEXT NOT NULL, book_id TEXT NOT NULL, revision INTEGER NOT NULL CHECK (revision >= 0),
  payload TEXT NOT NULL CHECK (json_valid(payload)),
  PRIMARY KEY (entity_id, book_id, revision),
  CHECK (json_extract(payload, '$.id') IS book_id AND json_extract(payload, '$.entityId') IS entity_id
    AND json_extract(payload, '$.revision') IS revision AND json_extract(payload, '$.currency') IS 'CNY')
) STRICT;

CREATE TABLE IF NOT EXISTS plugin_finance_period (
  entity_id TEXT NOT NULL, book_id TEXT NOT NULL, period_id TEXT NOT NULL, revision INTEGER NOT NULL,
  PRIMARY KEY (entity_id, book_id, period_id),
  FOREIGN KEY (entity_id,book_id,revision) REFERENCES plugin_finance_book_snapshot
) STRICT;

CREATE TABLE IF NOT EXISTS plugin_finance_receipt (
  entity_id TEXT NOT NULL, book_id TEXT NOT NULL, request_id TEXT NOT NULL, revision INTEGER NOT NULL,
  payload TEXT NOT NULL CHECK (json_valid(payload)),
  period_id TEXT GENERATED ALWAYS AS (json_extract(payload, '$.periodId')) STORED NOT NULL,
  actor_id TEXT GENERATED ALWAYS AS (json_extract(payload, '$.actorId')) STORED NOT NULL,
  command TEXT GENERATED ALWAYS AS (json_extract(payload, '$.command')) STORED NOT NULL,
  fingerprint TEXT GENERATED ALWAYS AS (json_extract(payload, '$.fingerprint')) STORED NOT NULL,
  PRIMARY KEY (entity_id, book_id, request_id),
  UNIQUE (entity_id, book_id, revision),
  CHECK (json_extract(payload, '$.requestId') IS request_id AND json_extract(payload, '$.revision') IS revision),
  FOREIGN KEY (entity_id,book_id,revision) REFERENCES plugin_finance_book_snapshot,
  FOREIGN KEY (entity_id,book_id,period_id) REFERENCES plugin_finance_period
) STRICT;

CREATE TABLE IF NOT EXISTS plugin_finance_account (
  entity_id TEXT NOT NULL, book_id TEXT NOT NULL, code TEXT NOT NULL, revision INTEGER NOT NULL,
  name TEXT NOT NULL, category TEXT NOT NULL, auxiliary TEXT, cash INTEGER CHECK (cash IN (0,1)),
  PRIMARY KEY (entity_id, book_id, code),
  FOREIGN KEY (entity_id,book_id,revision) REFERENCES plugin_finance_book_snapshot
) STRICT;

CREATE TABLE IF NOT EXISTS plugin_finance_closed_account (
  entity_id TEXT NOT NULL, book_id TEXT NOT NULL, period_id TEXT NOT NULL, code TEXT NOT NULL,
  revision INTEGER NOT NULL,
  PRIMARY KEY (entity_id,book_id,period_id,code),
  FOREIGN KEY (entity_id,book_id,period_id) REFERENCES plugin_finance_period,
  FOREIGN KEY (entity_id,book_id,code) REFERENCES plugin_finance_account,
  FOREIGN KEY (entity_id,book_id,revision) REFERENCES plugin_finance_book_snapshot
) STRICT;

CREATE TABLE IF NOT EXISTS plugin_finance_opening_line (
  entity_id TEXT NOT NULL, book_id TEXT NOT NULL, revision INTEGER NOT NULL, line_no INTEGER NOT NULL,
  code TEXT NOT NULL, auxiliary TEXT, side TEXT NOT NULL CHECK (side IN ('D','C')),
  cents INTEGER NOT NULL CHECK (cents > 0), memo TEXT,
  PRIMARY KEY (entity_id, book_id, line_no),
  FOREIGN KEY (entity_id,book_id,revision) REFERENCES plugin_finance_book_snapshot,
  FOREIGN KEY (entity_id,book_id,code) REFERENCES plugin_finance_account
) STRICT;

CREATE TABLE IF NOT EXISTS plugin_finance_voucher (
  entity_id TEXT NOT NULL, book_id TEXT NOT NULL, period_id TEXT NOT NULL,
  voucher_id TEXT NOT NULL, number TEXT NOT NULL, posting_seq INTEGER NOT NULL CHECK (posting_seq > 0),
  revision INTEGER NOT NULL, voucher_revision INTEGER NOT NULL, accounting_date TEXT NOT NULL,
  kind TEXT NOT NULL, summary TEXT NOT NULL, evidence TEXT NOT NULL, source_id TEXT, corrects TEXT,
  author TEXT NOT NULL, posted_by TEXT NOT NULL,
  PRIMARY KEY (entity_id, book_id, voucher_id),
  UNIQUE (entity_id, book_id, period_id, number),
  UNIQUE (entity_id, book_id, posting_seq),
  UNIQUE (entity_id, book_id, source_id),
  FOREIGN KEY (entity_id,book_id,revision) REFERENCES plugin_finance_book_snapshot,
  FOREIGN KEY (entity_id,book_id,period_id) REFERENCES plugin_finance_period,
  FOREIGN KEY (entity_id,book_id,corrects) REFERENCES plugin_finance_voucher DEFERRABLE INITIALLY DEFERRED
) STRICT;

CREATE TABLE IF NOT EXISTS plugin_finance_approval (
  entity_id TEXT NOT NULL, book_id TEXT NOT NULL, voucher_id TEXT NOT NULL,
  approved_revision INTEGER NOT NULL, reviewer TEXT NOT NULL, content_key TEXT NOT NULL,
  PRIMARY KEY (entity_id, book_id, voucher_id),
  FOREIGN KEY (entity_id,book_id,voucher_id) REFERENCES plugin_finance_voucher
) STRICT;

CREATE TABLE IF NOT EXISTS plugin_finance_journal_line (
  entity_id TEXT NOT NULL, book_id TEXT NOT NULL, voucher_id TEXT NOT NULL, line_no INTEGER NOT NULL,
  code TEXT NOT NULL, auxiliary TEXT, side TEXT NOT NULL CHECK (side IN ('D','C')),
  cents INTEGER NOT NULL CHECK (cents > 0), memo TEXT, flow TEXT,
  PRIMARY KEY (entity_id, book_id, voucher_id, line_no),
  FOREIGN KEY (entity_id,book_id,voucher_id) REFERENCES plugin_finance_voucher,
  FOREIGN KEY (entity_id,book_id,code) REFERENCES plugin_finance_account
) STRICT;
${immutable}
`

// The projection deliberately reads no Book payload. Prior months become opening
// balances, while the current month's turnover includes its closing entries.
export const trialBalance = `
WITH movement AS (
  SELECT code, CASE WHEN side='D' THEN cents ELSE -cents END AS opening, 0 AS debit, 0 AS credit
    FROM plugin_finance_opening_line
    WHERE entity_id=$entity AND book_id=$book AND revision<=$cutoff
  UNION ALL
  SELECT l.code,
    CASE WHEN v.period_id<$period THEN CASE WHEN l.side='D' THEN l.cents ELSE -l.cents END ELSE 0 END,
    CASE WHEN v.period_id=$period AND l.side='D' THEN l.cents ELSE 0 END,
    CASE WHEN v.period_id=$period AND l.side='C' THEN l.cents ELSE 0 END
    FROM plugin_finance_voucher v JOIN plugin_finance_journal_line l USING(entity_id,book_id,voucher_id)
    WHERE v.entity_id=$entity AND v.book_id=$book AND v.revision<=$cutoff AND v.period_id<=$period
), closed_chart AS (
  SELECT code FROM plugin_finance_closed_account
  WHERE entity_id=$entity AND book_id=$book AND period_id=$period AND revision<=$cutoff
), totals AS (
  SELECT code, SUM(opening) AS opening, SUM(debit) AS debit, SUM(credit) AS credit FROM movement GROUP BY code
)
SELECT a.code, a.name, a.category, a.auxiliary, a.cash,
  COALESCE(t.opening,0) AS opening, COALESCE(t.debit,0) AS debit, COALESCE(t.credit,0) AS credit
  FROM plugin_finance_account a LEFT JOIN totals t USING(code)
  WHERE a.entity_id=$entity AND a.book_id=$book AND a.revision<=$cutoff
    AND (NOT EXISTS (SELECT 1 FROM closed_chart) OR a.code IN (SELECT code FROM closed_chart))
    AND EXISTS (SELECT 1 FROM plugin_finance_period
      WHERE entity_id=$entity AND book_id=$book AND period_id=$period AND revision<=$cutoff)
  ORDER BY a.code
`
