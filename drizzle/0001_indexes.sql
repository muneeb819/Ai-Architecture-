CREATE INDEX "kb_chunks_document_id_idx" ON "kb_chunks" USING btree ("document_id");--> statement-breakpoint
CREATE INDEX "kb_chunks_fts_idx" ON "kb_chunks" USING gin (to_tsvector('english', "heading" || ' ' || "content"));--> statement-breakpoint
CREATE INDEX "messages_conversation_id_idx" ON "messages" USING btree ("conversation_id");