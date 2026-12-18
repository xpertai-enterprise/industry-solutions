-- Initial Sales Reconciliation schema; apply transactionally before enabling the workbench.
-- Generated from the plugin TypeORM entities. No existing rows are modified or deleted.
-- Uses the PostgreSQL 13+ built-in gen_random_uuid(); no extension installation is required.
SET LOCAL lock_timeout = '10s';
SELECT pg_advisory_xact_lock(hashtext('sales_reconciliation:initial-schema'));

CREATE TABLE IF NOT EXISTS "plugin_sales_reconciliation_batch" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "tenantId" character varying, "organizationId" character varying, "createdById" character varying, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "batchCode" character varying NOT NULL, "companyCode" character varying NOT NULL, "companyName" character varying NOT NULL, "fiscalYear" integer NOT NULL, "period" integer NOT NULL, "revisionNo" integer NOT NULL DEFAULT '1', "status" character varying NOT NULL DEFAULT 'draft', "sourceReadiness" jsonb, "totals" jsonb, "parentBatchId" uuid, "sealedAt" TIMESTAMP WITH TIME ZONE, "sealedById" character varying, "rowVersion" integer NOT NULL, CONSTRAINT "PK_1eec1520e07d4f438da972403e6" PRIMARY KEY ("id"));

CREATE INDEX IF NOT EXISTS "IDX_2a8225b32d4f5010574c321b0c" ON "plugin_sales_reconciliation_batch" ("tenantId") ;

CREATE INDEX IF NOT EXISTS "IDX_26dbbca0e950a425286ca11699" ON "plugin_sales_reconciliation_batch" ("organizationId") ;

CREATE INDEX IF NOT EXISTS "IDX_00b850ff7ddcd79111fc69fef5" ON "plugin_sales_reconciliation_batch" ("tenantId", "organizationId", "status") ;

CREATE UNIQUE INDEX IF NOT EXISTS "IDX_b07ca6ced0a3fb3f759f97d761" ON "plugin_sales_reconciliation_batch" ("tenantId", "organizationId", "batchCode") ;

CREATE TABLE IF NOT EXISTS "plugin_sales_reconciliation_source_file" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "tenantId" character varying, "organizationId" character varying, "createdById" character varying, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "batchId" uuid NOT NULL, "role" character varying NOT NULL, "originalName" character varying NOT NULL, "mimeType" character varying NOT NULL, "size" integer NOT NULL, "fileHash" character varying NOT NULL, "fileReference" jsonb, "rowCount" integer NOT NULL DEFAULT '0', "status" character varying NOT NULL DEFAULT 'uploaded', "errorMessage" text, CONSTRAINT "PK_cb0f49e104e2bcde9f7127c8094" PRIMARY KEY ("id"));

CREATE INDEX IF NOT EXISTS "IDX_77c435444b8a3b30d40941fb78" ON "plugin_sales_reconciliation_source_file" ("tenantId") ;

CREATE INDEX IF NOT EXISTS "IDX_e80b54148652c42e1967744c2f" ON "plugin_sales_reconciliation_source_file" ("organizationId") ;

CREATE INDEX IF NOT EXISTS "IDX_afd8aa012ed9ac78071970e5c8" ON "plugin_sales_reconciliation_source_file" ("tenantId", "organizationId", "batchId", "role") ;

CREATE TABLE IF NOT EXISTS "plugin_sales_reconciliation_invoice_record" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "tenantId" character varying, "organizationId" character varying, "createdById" character varying, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "batchId" uuid NOT NULL, "sourceType" character varying NOT NULL, "businessKey" character varying NOT NULL, "invoiceNo" character varying NOT NULL, "referenceInvoiceNo" character varying, "customerCode" character varying, "customerName" character varying, "customerTaxNo" character varying, "invoiceDate" date, "currency" character varying NOT NULL DEFAULT 'CNY', "materialCode" character varying, "materialName" character varying, "quantity" double precision, "grossAmount" double precision NOT NULL DEFAULT '0', "taxAmount" double precision NOT NULL DEFAULT '0', "netAmount" double precision NOT NULL DEFAULT '0', "materialGroup" character varying, "invoiceUser" character varying, "incomeType" character varying, "status" character varying NOT NULL DEFAULT 'pending', "matchedRecordId" uuid, "grossDifference" double precision NOT NULL DEFAULT '0', "taxDifference" double precision NOT NULL DEFAULT '0', "netDifference" double precision NOT NULL DEFAULT '0', "rowVersion" integer NOT NULL, CONSTRAINT "PK_53e437c1106bd5a12187f1b57c4" PRIMARY KEY ("id"));

CREATE INDEX IF NOT EXISTS "IDX_2ece345a043ccece79cb6169dc" ON "plugin_sales_reconciliation_invoice_record" ("tenantId") ;

CREATE INDEX IF NOT EXISTS "IDX_759e78d2e590ed51590f288f5e" ON "plugin_sales_reconciliation_invoice_record" ("organizationId") ;

CREATE INDEX IF NOT EXISTS "IDX_615d06aa9638e27610f515701d" ON "plugin_sales_reconciliation_invoice_record" ("tenantId", "organizationId", "batchId", "status") ;

CREATE INDEX IF NOT EXISTS "IDX_fc54f9996ea7a1cf23760517ed" ON "plugin_sales_reconciliation_invoice_record" ("tenantId", "organizationId", "batchId", "customerCode") ;

CREATE INDEX IF NOT EXISTS "IDX_d6f87016629244e5b1d993568a" ON "plugin_sales_reconciliation_invoice_record" ("tenantId", "organizationId", "batchId", "invoiceNo") ;

CREATE INDEX IF NOT EXISTS "IDX_03eba231d506ba247598267489" ON "plugin_sales_reconciliation_invoice_record" ("tenantId", "organizationId", "batchId", "sourceType") ;

CREATE TABLE IF NOT EXISTS "plugin_sales_reconciliation_master_data" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "tenantId" character varying, "organizationId" character varying, "createdById" character varying, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "batchId" uuid NOT NULL, "dataType" character varying NOT NULL, "entryKey" character varying NOT NULL, "data" jsonb NOT NULL, CONSTRAINT "PK_c35e54b9a40c5a00397b9b6e5f3" PRIMARY KEY ("id"));

CREATE INDEX IF NOT EXISTS "IDX_c3a6b1a70e9231601c063e960d" ON "plugin_sales_reconciliation_master_data" ("tenantId") ;

CREATE INDEX IF NOT EXISTS "IDX_0f544bdbbde88310e56262a724" ON "plugin_sales_reconciliation_master_data" ("organizationId") ;

CREATE UNIQUE INDEX IF NOT EXISTS "IDX_c9d133fb84dd30a2aef3cc4df4" ON "plugin_sales_reconciliation_master_data" ("tenantId", "organizationId", "batchId", "dataType", "entryKey") ;

CREATE TABLE IF NOT EXISTS "plugin_sales_reconciliation_rule" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "tenantId" character varying, "organizationId" character varying, "createdById" character varying, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "ruleCode" character varying NOT NULL, "name" character varying NOT NULL, "ruleType" character varying NOT NULL, "status" character varying NOT NULL DEFAULT 'draft', "version" integer NOT NULL DEFAULT '1', "priority" integer NOT NULL DEFAULT '100', "effectiveFrom" date, "effectiveTo" date, "conditionJson" jsonb NOT NULL, "actionJson" jsonb NOT NULL, "description" text, CONSTRAINT "PK_301b167ead3afabe7f50ac8d844" PRIMARY KEY ("id"));

CREATE INDEX IF NOT EXISTS "IDX_5a0fced5853629c40f9b952ec9" ON "plugin_sales_reconciliation_rule" ("tenantId") ;

CREATE INDEX IF NOT EXISTS "IDX_342118815b7a4dc01acc845aef" ON "plugin_sales_reconciliation_rule" ("organizationId") ;

CREATE INDEX IF NOT EXISTS "IDX_84fc59ef216a74fc7b70a13d83" ON "plugin_sales_reconciliation_rule" ("tenantId", "organizationId", "status", "priority") ;

CREATE UNIQUE INDEX IF NOT EXISTS "IDX_322a9db382ba413dab4c31cc09" ON "plugin_sales_reconciliation_rule" ("tenantId", "organizationId", "ruleCode", "version") ;

CREATE TABLE IF NOT EXISTS "plugin_sales_reconciliation_exception_case" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "tenantId" character varying, "organizationId" character varying, "createdById" character varying, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "batchId" uuid NOT NULL, "invoiceRecordId" uuid, "type" character varying NOT NULL, "severity" character varying NOT NULL, "status" character varying NOT NULL DEFAULT 'open', "title" character varying NOT NULL, "reason" text NOT NULL, "evidence" jsonb NOT NULL, "aiSuggestion" text NOT NULL, "decision" character varying, "ownerId" character varying, "reviewNote" text, "reviewedAt" TIMESTAMP WITH TIME ZONE, CONSTRAINT "PK_de3d210f0ac74897c044e4bafca" PRIMARY KEY ("id"));

CREATE INDEX IF NOT EXISTS "IDX_ae1244b9948b1b4a3cce76128d" ON "plugin_sales_reconciliation_exception_case" ("tenantId") ;

CREATE INDEX IF NOT EXISTS "IDX_ecf00aa1341e9ab56fd9973123" ON "plugin_sales_reconciliation_exception_case" ("organizationId") ;

CREATE INDEX IF NOT EXISTS "IDX_20df04a9906d547687da51b130" ON "plugin_sales_reconciliation_exception_case" ("tenantId", "organizationId", "batchId", "severity") ;

CREATE INDEX IF NOT EXISTS "IDX_9ca9dbd8ad9d6c6bbf3e9cdd13" ON "plugin_sales_reconciliation_exception_case" ("tenantId", "organizationId", "batchId", "status") ;

CREATE TABLE IF NOT EXISTS "plugin_sales_reconciliation_review_action" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "tenantId" character varying, "organizationId" character varying, "createdById" character varying, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "exceptionId" uuid NOT NULL, "action" character varying NOT NULL, "fromStatus" character varying NOT NULL, "toStatus" character varying NOT NULL, "changeSummary" text NOT NULL, CONSTRAINT "PK_5cb7cf55390e94c4feca95a6128" PRIMARY KEY ("id"));

CREATE INDEX IF NOT EXISTS "IDX_52533f7e417886589293b6aa28" ON "plugin_sales_reconciliation_review_action" ("tenantId") ;

CREATE INDEX IF NOT EXISTS "IDX_5deb9fbee80ace4502343a99e7" ON "plugin_sales_reconciliation_review_action" ("organizationId") ;

CREATE INDEX IF NOT EXISTS "IDX_3497dc0494124710867045b5ee" ON "plugin_sales_reconciliation_review_action" ("tenantId", "organizationId", "exceptionId") ;

CREATE TABLE IF NOT EXISTS "plugin_sales_reconciliation_run" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "tenantId" character varying, "organizationId" character varying, "createdById" character varying, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "batchId" uuid NOT NULL, "status" character varying NOT NULL DEFAULT 'queued', "phase" character varying NOT NULL DEFAULT 'queued', "progress" integer NOT NULL DEFAULT '0', "jobId" character varying, "metrics" jsonb, "startedAt" TIMESTAMP WITH TIME ZONE, "finishedAt" TIMESTAMP WITH TIME ZONE, "errorMessage" text, CONSTRAINT "PK_8c35f72dd56f89a0a24699b9245" PRIMARY KEY ("id"));

CREATE INDEX IF NOT EXISTS "IDX_596ceb161c48020fac53d416e5" ON "plugin_sales_reconciliation_run" ("tenantId") ;

CREATE INDEX IF NOT EXISTS "IDX_0e7131b17a49526e98eed8fe55" ON "plugin_sales_reconciliation_run" ("organizationId") ;

CREATE INDEX IF NOT EXISTS "IDX_a7735acdf1f68d02e33e34a13e" ON "plugin_sales_reconciliation_run" ("tenantId", "organizationId", "status") ;

CREATE INDEX IF NOT EXISTS "IDX_ffbe2b38197dfa40516002c84f" ON "plugin_sales_reconciliation_run" ("tenantId", "organizationId", "batchId", "createdAt") ;

CREATE TABLE IF NOT EXISTS "plugin_sales_reconciliation_export_artifact" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "tenantId" character varying, "organizationId" character varying, "createdById" character varying, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "batchId" uuid NOT NULL, "runId" uuid, "fileName" character varying NOT NULL, "mimeType" character varying NOT NULL, "size" integer NOT NULL, "fileReference" jsonb NOT NULL, CONSTRAINT "PK_487884cb57fd89df0100f5ab13d" PRIMARY KEY ("id"));

CREATE INDEX IF NOT EXISTS "IDX_525746d711d20bcb289200e0ad" ON "plugin_sales_reconciliation_export_artifact" ("tenantId") ;

CREATE INDEX IF NOT EXISTS "IDX_b80f770d3d28d631b3fd693351" ON "plugin_sales_reconciliation_export_artifact" ("organizationId") ;

CREATE INDEX IF NOT EXISTS "IDX_960499a45c04031c0f53c99a6b" ON "plugin_sales_reconciliation_export_artifact" ("tenantId", "organizationId", "batchId", "createdAt") ;

CREATE TABLE IF NOT EXISTS "plugin_sales_reconciliation_audit_event" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "tenantId" character varying, "organizationId" character varying, "createdById" character varying, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "batchId" uuid NOT NULL, "entityType" character varying NOT NULL, "entityId" character varying NOT NULL, "action" character varying NOT NULL, "summary" character varying NOT NULL, "detail" jsonb, CONSTRAINT "PK_a691dc56f540b10f8e20083733a" PRIMARY KEY ("id"));

CREATE INDEX IF NOT EXISTS "IDX_18cf5a349d346545859eee6e93" ON "plugin_sales_reconciliation_audit_event" ("tenantId") ;

CREATE INDEX IF NOT EXISTS "IDX_0c8eef6c6be3ae2ac3b0cb0b68" ON "plugin_sales_reconciliation_audit_event" ("organizationId") ;

CREATE INDEX IF NOT EXISTS "IDX_6a5b3924949803dd79bf93a4f3" ON "plugin_sales_reconciliation_audit_event" ("tenantId", "organizationId", "batchId", "createdAt") ;
