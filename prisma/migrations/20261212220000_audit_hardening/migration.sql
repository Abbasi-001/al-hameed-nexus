-- Audit hardening (v0.9.4): TRUNCATE guards, query-pattern indexes. (Range CHECKs and the single-default AI provider index already exist.)

-- 1) Row-level immutability triggers do not fire on TRUNCATE; block it explicitly.
CREATE TRIGGER journal_line_no_truncate     BEFORE TRUNCATE ON "JournalLine"     FOR EACH STATEMENT EXECUTE FUNCTION nexus_block_mutation();
CREATE TRIGGER journal_entry_no_truncate    BEFORE TRUNCATE ON "JournalEntry"    FOR EACH STATEMENT EXECUTE FUNCTION nexus_block_mutation();
CREATE TRIGGER progress_history_no_truncate BEFORE TRUNCATE ON "ProgressHistory" FOR EACH STATEMENT EXECUTE FUNCTION nexus_block_mutation();
CREATE TRIGGER task_event_no_truncate       BEFORE TRUNCATE ON "TaskEvent"       FOR EACH STATEMENT EXECUTE FUNCTION nexus_block_mutation();
CREATE TRIGGER document_no_truncate         BEFORE TRUNCATE ON "Document"        FOR EACH STATEMENT EXECUTE FUNCTION nexus_block_mutation();

-- 2) Indexes matching real query patterns (ledger reports filter POSTED + date; invitations are replaced by employee/client).
DROP INDEX IF EXISTS "JournalEntry_status_idx";
CREATE INDEX "JournalEntry_status_date_idx" ON "JournalEntry"("status", "date");
CREATE INDEX "Invitation_employeeId_idx" ON "Invitation"("employeeId");
CREATE INDEX "Invitation_clientId_idx" ON "Invitation"("clientId");
