import {
  integer,
  jsonb,
  pgTable,
  real,
  serial,
  text,
  timestamp,
  boolean,
  index,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const kbDocuments = pgTable("kb_documents", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  source: text("source").notNull().default("manual"),
  tags: text("tags").notNull().default(""),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const kbChunks = pgTable(
  "kb_chunks",
  {
    id: serial("id").primaryKey(),
    documentId: integer("document_id")
      .notNull()
      .references(() => kbDocuments.id, { onDelete: "cascade" }),
    ordinal: integer("ordinal").notNull(),
    heading: text("heading").notNull().default(""),
    content: text("content").notNull(),
    tokens: integer("tokens").notNull().default(0),
  },
  (t) => ({
    docIdx: index("kb_chunks_document_id_idx").on(t.documentId),
    // GIN index for the FTS query in searchKb — expression must match its WHERE clause exactly.
    ftsIdx: index("kb_chunks_fts_idx").using(
      "gin",
      sql`to_tsvector('english', ${t.heading} || ' ' || ${t.content})`,
    ),
  }),
);

export const conversations = pgTable("conversations", {
  id: serial("id").primaryKey(),
  title: text("title").notNull().default("New session"),
  role: text("role").notNull().default("architect"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const messages = pgTable(
  "messages",
  {
    id: serial("id").primaryKey(),
    conversationId: integer("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    author: text("author").notNull(), // user | bot
    content: text("content").notNull(),
    meta: jsonb("meta").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => ({
    convIdx: index("messages_conversation_id_idx").on(t.conversationId),
  }),
);

export const incidents = pgTable("incidents", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  severity: text("severity").notNull().default("medium"), // low|medium|high|critical
  status: text("status").notNull().default("open"), // open|investigating|mitigated|resolved
  component: text("component").notNull().default("general"),
  symptoms: text("symptoms").notNull().default(""),
  rootCause: text("root_cause").notNull().default(""),
  fix: text("fix").notNull().default(""),
  rollbackPlan: text("rollback_plan").notNull().default(""),
  timeline: jsonb("timeline")
    .$type<{ at: string; note: string }[]>()
    .notNull()
    .default([]),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const evalCases = pgTable("eval_cases", {
  id: serial("id").primaryKey(),
  role: text("role").notNull().default("troubleshooter"),
  prompt: text("prompt").notNull(),
  mustInclude: text("must_include").notNull().default(""), // comma separated
  mustNotInclude: text("must_not_include").notNull().default(""),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const evalRuns = pgTable("eval_runs", {
  id: serial("id").primaryKey(),
  total: integer("total").notNull(),
  passed: integer("passed").notNull(),
  avgLatencyMs: integer("avg_latency_ms").notNull().default(0),
  engine: text("engine").notNull().default("deterministic"),
  results: jsonb("results")
    .$type<
      {
        caseId: number;
        prompt: string;
        pass: boolean;
        missing: string[];
        forbidden: string[];
        latencyMs: number;
      }[]
    >()
    .notNull()
    .default([]),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const llmLogs = pgTable("llm_logs", {
  id: serial("id").primaryKey(),
  kind: text("kind").notNull().default("chat"), // chat | eval | diagnose
  role: text("role").notNull().default(""),
  engine: text("engine").notNull().default("deterministic"), // deterministic | llm | llm-fallback
  latencyMs: integer("latency_ms").notNull().default(0),
  inputTokens: integer("input_tokens").notNull().default(0),
  outputTokens: integer("output_tokens").notNull().default(0),
  costUsd: real("cost_usd").notNull().default(0),
  retrieved: integer("retrieved").notNull().default(0),
  ok: boolean("ok").notNull().default(true),
  error: text("error").notNull().default(""),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const auditLogs = pgTable("audit_logs", {
  id: serial("id").primaryKey(),
  action: text("action").notNull(),
  detail: text("detail").notNull().default(""),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
