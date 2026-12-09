/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { MigrationStep } from "./migration";

export const BRAIN_MIGRATIONS: readonly MigrationStep[] = [
  {
    version: 13,
    description: "create brain workflow journal, thread state, and branch lineage tables",
    up: (driver) => {
      driver.database.exec(`
        CREATE TABLE IF NOT EXISTS brain_workflow_runs(
          run_id TEXT PRIMARY KEY,
          workflow_name TEXT NOT NULL,
          thread_id TEXT,
          resource_id TEXT,
          status TEXT NOT NULL CHECK (status IN ('pending', 'running', 'suspended', 'success', 'failed', 'canceled')),
          active_step_id TEXT,
          run_generation INTEGER NOT NULL DEFAULT 1,
          run_token TEXT NOT NULL,
          last_seq INTEGER NOT NULL DEFAULT 0,
          state_seq INTEGER NOT NULL DEFAULT 0,
          state_patch_count INTEGER NOT NULL DEFAULT 0,
          state_patch_bytes INTEGER NOT NULL DEFAULT 0,
          state_bytes INTEGER,
          header_json TEXT NOT NULL DEFAULT '{}',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS brain_workflow_runs_status_idx
          ON brain_workflow_runs(status, updated_at DESC);
        CREATE INDEX IF NOT EXISTS brain_workflow_runs_thread_idx
          ON brain_workflow_runs(thread_id, updated_at DESC);

        CREATE TABLE IF NOT EXISTS brain_workflow_entries(
          run_id TEXT NOT NULL,
          seq INTEGER NOT NULL,
          kind TEXT NOT NULL CHECK (kind IN ('step', 'step-patch', 'state', 'state-patch', 'state-base', 'state-draft')),
          step_id TEXT,
          first_seq INTEGER,
          payload_json TEXT NOT NULL,
          created_at TEXT NOT NULL,
          PRIMARY KEY(run_id, seq),
          FOREIGN KEY(run_id) REFERENCES brain_workflow_runs(run_id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS brain_workflow_entries_step_idx
          ON brain_workflow_entries(run_id, step_id, seq);

        CREATE TABLE IF NOT EXISTS brain_thread_state(
          thread_id TEXT NOT NULL,
          slot_key TEXT NOT NULL,
          revision INTEGER NOT NULL DEFAULT 1,
          value_json TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          PRIMARY KEY(thread_id, slot_key)
        );
        CREATE INDEX IF NOT EXISTS brain_thread_state_slot_idx
          ON brain_thread_state(slot_key, updated_at DESC);

        CREATE TABLE IF NOT EXISTS brain_thread_branches(
          thread_id TEXT PRIMARY KEY,
          parent_thread_id TEXT NOT NULL,
          fork_entry_id TEXT,
          state TEXT NOT NULL CHECK (state IN ('pending', 'ready')),
          metadata_json TEXT NOT NULL DEFAULT '{}',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS brain_thread_branches_parent_idx
          ON brain_thread_branches(parent_thread_id, state, created_at DESC);
      `);
    },
  },
  {
    version: 14,
    description: "create observational memory, signal queue, background task, and scorer tables",
    up: (driver) => {
      driver.database.exec(`
        CREATE TABLE IF NOT EXISTS brain_om_records(
          record_id TEXT PRIMARY KEY,
          scope_key TEXT NOT NULL,
          thread_id TEXT,
          resource_id TEXT,
          generation_count INTEGER NOT NULL DEFAULT 0,
          active_observations TEXT NOT NULL DEFAULT '',
          last_observed_at TEXT,
          last_buffered_at_time TEXT,
          last_buffered_at_tokens INTEGER NOT NULL DEFAULT 0,
          pending_message_tokens INTEGER NOT NULL DEFAULT 0,
          buffered_reflection TEXT,
          reflected_line_count INTEGER NOT NULL DEFAULT 0,
          observed_message_ids_json TEXT NOT NULL DEFAULT '[]',
          flags_json TEXT NOT NULL DEFAULT '{}',
          superseded_by TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS brain_om_records_scope_head_idx
          ON brain_om_records(scope_key, superseded_by, generation_count DESC);

        CREATE TABLE IF NOT EXISTS brain_om_chunks(
          chunk_id TEXT PRIMARY KEY,
          record_id TEXT NOT NULL,
          cycle_id TEXT NOT NULL,
          seq INTEGER NOT NULL,
          start_at TEXT,
          last_observed_at TEXT NOT NULL,
          token_count INTEGER NOT NULL DEFAULT 0,
          content TEXT NOT NULL,
          created_at TEXT NOT NULL,
          UNIQUE(record_id, cycle_id),
          FOREIGN KEY(record_id) REFERENCES brain_om_records(record_id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS brain_om_chunks_record_seq_idx
          ON brain_om_chunks(record_id, seq ASC);

        CREATE TABLE IF NOT EXISTS brain_signals(
          signal_id TEXT PRIMARY KEY,
          thread_id TEXT NOT NULL,
          category TEXT NOT NULL CHECK (category IN ('user', 'state', 'reactive', 'notification')),
          cache_key TEXT,
          transient INTEGER NOT NULL DEFAULT 0 CHECK (transient IN (0, 1)),
          status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'taken', 'consumed', 'discarded')),
          taken_by_run_id TEXT,
          payload_json TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS brain_signals_thread_status_idx
          ON brain_signals(thread_id, status, created_at ASC);
        CREATE INDEX IF NOT EXISTS brain_signals_run_idx
          ON brain_signals(taken_by_run_id, status);

        CREATE TABLE IF NOT EXISTS brain_background_tasks(
          task_id TEXT PRIMARY KEY,
          session_id TEXT NOT NULL,
          thread_id TEXT,
          kind TEXT NOT NULL,
          title TEXT NOT NULL,
          status TEXT NOT NULL CHECK (status IN ('pending', 'running', 'completed', 'failed', 'cancelled')),
          pid INTEGER,
          input_json TEXT NOT NULL DEFAULT '{}',
          result_json TEXT,
          error TEXT,
          started_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          finished_at TEXT
        );
        CREATE INDEX IF NOT EXISTS brain_background_tasks_session_idx
          ON brain_background_tasks(session_id, status, updated_at DESC);

        CREATE TABLE IF NOT EXISTS brain_scores(
          score_id TEXT PRIMARY KEY,
          scorer_id TEXT NOT NULL,
          run_id TEXT,
          session_id TEXT,
          thread_id TEXT,
          score REAL NOT NULL,
          passed INTEGER NOT NULL CHECK (passed IN (0, 1)),
          reason TEXT,
          metadata_json TEXT NOT NULL DEFAULT '{}',
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS brain_scores_target_idx
          ON brain_scores(scorer_id, session_id, created_at DESC);
      `);
    },
  },
  {
    version: 15,
    description: "create persistent codebase index, dependency edges, semantic vectors, and provenance knowledge graph tables",
    up: (driver) => {
      driver.database.exec(`
        CREATE TABLE IF NOT EXISTS codebase_files(
          root_key TEXT NOT NULL,
          rel_path TEXT NOT NULL,
          mtime_ms INTEGER NOT NULL,
          size_bytes INTEGER NOT NULL,
          sha256 TEXT NOT NULL,
          language TEXT NOT NULL,
          symbols_json TEXT NOT NULL DEFAULT '[]',
          updated_at TEXT NOT NULL,
          PRIMARY KEY(root_key, rel_path)
        );
        CREATE INDEX IF NOT EXISTS codebase_files_root_idx
          ON codebase_files(root_key, updated_at DESC);

        CREATE TABLE IF NOT EXISTS codebase_chunks(
          chunk_id TEXT PRIMARY KEY,
          root_key TEXT NOT NULL,
          rel_path TEXT NOT NULL,
          start_line INTEGER NOT NULL,
          end_line INTEGER NOT NULL,
          symbol_name TEXT NOT NULL DEFAULT '',
          chunk_kind TEXT NOT NULL DEFAULT 'block',
          content TEXT NOT NULL,
          tokens_approx INTEGER NOT NULL DEFAULT 0,
          vector_json TEXT,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS codebase_chunks_file_idx
          ON codebase_chunks(root_key, rel_path, start_line ASC);

        CREATE VIRTUAL TABLE IF NOT EXISTS codebase_chunks_fts USING fts5(
          chunk_id UNINDEXED,
          root_key UNINDEXED,
          rel_path,
          symbol_name,
          content
        );

        CREATE TABLE IF NOT EXISTS codebase_edges(
          edge_id TEXT PRIMARY KEY,
          root_key TEXT NOT NULL,
          from_file TEXT NOT NULL,
          from_symbol TEXT NOT NULL DEFAULT '',
          edge_kind TEXT NOT NULL CHECK (edge_kind IN ('call', 'import', 'api_route', 'db_table', 'export')),
          to_target TEXT NOT NULL,
          line INTEGER NOT NULL DEFAULT 1,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS codebase_edges_from_idx
          ON codebase_edges(root_key, from_file, edge_kind);
        CREATE INDEX IF NOT EXISTS codebase_edges_to_idx
          ON codebase_edges(root_key, to_target, edge_kind);

        CREATE TABLE IF NOT EXISTS memory_vectors(
          vector_id TEXT PRIMARY KEY,
          scope_key TEXT NOT NULL,
          source_kind TEXT NOT NULL CHECK (source_kind IN ('knowledge', 'om', 'reflection')),
          source_id TEXT NOT NULL,
          dims INTEGER NOT NULL,
          vector_json TEXT NOT NULL,
          text_preview TEXT NOT NULL DEFAULT '',
          metadata_json TEXT NOT NULL DEFAULT '{}',
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS memory_vectors_scope_idx
          ON memory_vectors(scope_key, source_kind, updated_at DESC);

        CREATE TABLE IF NOT EXISTS knowledge_nodes(
          node_id TEXT PRIMARY KEY,
          scope_key TEXT NOT NULL,
          slug TEXT NOT NULL,
          title TEXT NOT NULL,
          origin TEXT NOT NULL CHECK (origin IN ('verified', 'inferred')),
          source_url TEXT,
          verified_at TEXT,
          confidence REAL NOT NULL DEFAULT 1.0,
          body TEXT NOT NULL,
          tags_json TEXT NOT NULL DEFAULT '[]',
          updated_at TEXT NOT NULL,
          UNIQUE(scope_key, slug)
        );
        CREATE INDEX IF NOT EXISTS knowledge_nodes_scope_idx
          ON knowledge_nodes(scope_key, origin, updated_at DESC);

        CREATE TABLE IF NOT EXISTS knowledge_edges(
          edge_id TEXT PRIMARY KEY,
          from_node_id TEXT NOT NULL,
          to_ref TEXT NOT NULL,
          relation TEXT NOT NULL DEFAULT 'wikilink',
          updated_at TEXT NOT NULL,
          FOREIGN KEY(from_node_id) REFERENCES knowledge_nodes(node_id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS knowledge_edges_from_idx
          ON knowledge_edges(from_node_id, to_ref);
      `);
    },
  },
  {
    version: 16,
    description: "create content-addressed SQLite rewind blob, turn entry, and file decision tables",
    up: (driver) => {
      driver.database.exec(`
        CREATE TABLE IF NOT EXISTS rewind_blobs(
          sha256 TEXT PRIMARY KEY,
          byte_length INTEGER NOT NULL,
          content TEXT NOT NULL,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS rewind_turn_entries(
          entry_id TEXT PRIMARY KEY,
          session_id TEXT NOT NULL,
          prompt_id TEXT NOT NULL DEFAULT '',
          tool_call_id TEXT NOT NULL,
          tool_name TEXT NOT NULL,
          path_key TEXT NOT NULL,
          file_path TEXT NOT NULL,
          existed INTEGER NOT NULL CHECK (existed IN (0, 1)),
          blob_sha256 TEXT,
          captured_at INTEGER NOT NULL,
          UNIQUE(session_id, prompt_id, tool_call_id, path_key)
        );
        CREATE INDEX IF NOT EXISTS rewind_turn_session_idx
          ON rewind_turn_entries(session_id, prompt_id, captured_at DESC);
        CREATE INDEX IF NOT EXISTS rewind_turn_blob_idx
          ON rewind_turn_entries(blob_sha256);

        CREATE TABLE IF NOT EXISTS rewind_decisions(
          session_id TEXT NOT NULL,
          path_key TEXT NOT NULL,
          file_path TEXT NOT NULL,
          action TEXT NOT NULL CHECK (action IN ('keep', 'undo')),
          tool_call_ids_json TEXT NOT NULL DEFAULT '[]',
          decided_at INTEGER NOT NULL,
          PRIMARY KEY(session_id, path_key)
        );
      `);
    },
  },
  {
    version: 17,
    description: "add covering vector index and FTS5 index for scoped knowledge retrieval",
    up: (driver) => {
      driver.database.exec(`
        CREATE INDEX IF NOT EXISTS memory_vectors_cover_idx
          ON memory_vectors(scope_key, source_kind, updated_at DESC, vector_id);

        CREATE VIRTUAL TABLE IF NOT EXISTS knowledge_nodes_fts USING fts5(
          node_id UNINDEXED,
          scope_key UNINDEXED,
          title,
          body,
          tags_text,
          tokens
        );

        DELETE FROM knowledge_nodes_fts;
        INSERT INTO knowledge_nodes_fts(node_id, scope_key, title, body, tags_text, tokens)
          SELECT node_id, scope_key, title, body, tags_json, '' FROM knowledge_nodes;

        CREATE TRIGGER IF NOT EXISTS knowledge_nodes_fts_ad
          AFTER DELETE ON knowledge_nodes
        BEGIN
          DELETE FROM knowledge_nodes_fts WHERE node_id = old.node_id;
        END;
      `);
    },
  },
  {
    version: 18,
    description: "add persistent multi-language symbol index, FTS5 symbol search, and covering vector index for Search Brain",
    up: (driver) => {
      driver.database.exec(`
        CREATE TABLE IF NOT EXISTS codebase_symbols(
          symbol_id TEXT PRIMARY KEY,
          root_key TEXT NOT NULL,
          rel_path TEXT NOT NULL,
          name TEXT NOT NULL,
          kind TEXT NOT NULL,
          container_name TEXT NOT NULL DEFAULT '',
          start_line INTEGER NOT NULL,
          end_line INTEGER NOT NULL,
          signature TEXT NOT NULL DEFAULT '',
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS codebase_symbols_root_name_idx
          ON codebase_symbols(root_key, name COLLATE NOCASE);
        CREATE INDEX IF NOT EXISTS codebase_symbols_file_idx
          ON codebase_symbols(root_key, rel_path);

        CREATE VIRTUAL TABLE IF NOT EXISTS codebase_symbols_fts USING fts5(
          symbol_id UNINDEXED,
          root_key UNINDEXED,
          rel_path,
          name,
          kind,
          signature
        );

        CREATE INDEX IF NOT EXISTS codebase_chunks_vec_idx
          ON codebase_chunks(root_key, updated_at DESC, chunk_id)
          WHERE vector_json IS NOT NULL;
      `);
    },
  },
  {
    version: 19,
    description: "create authoritative directory discovery frontier, worker leases, 3-axis file coverage ledger, and generation pinning tables",
    up: (driver) => {
      driver.database.exec(`
        CREATE TABLE IF NOT EXISTS codebase_discovery_runs(
          run_id TEXT PRIMARY KEY,
          root_key TEXT NOT NULL,
          generation INTEGER NOT NULL,
          status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'finalizing', 'complete', 'partial', 'failed', 'cancelled')),
          started_at INTEGER NOT NULL,
          completed_at INTEGER,
          error_code TEXT,
          UNIQUE(root_key, generation)
        );
        CREATE INDEX IF NOT EXISTS codebase_discovery_runs_root_idx
          ON codebase_discovery_runs(root_key, generation DESC);

        CREATE TABLE IF NOT EXISTS codebase_discovery_dirs(
          dir_id TEXT PRIMARY KEY,
          root_key TEXT NOT NULL,
          run_id TEXT NOT NULL,
          generation INTEGER NOT NULL,
          canonical_rel TEXT NOT NULL,
          canonical_target TEXT NOT NULL,
          platform_path_key TEXT NOT NULL,
          state TEXT NOT NULL CHECK (state IN ('queued', 'processing', 'done', 'excluded_by_policy', 'inaccessible', 'failed')),
          lease_owner TEXT,
          lease_expires_at INTEGER,
          last_heartbeat_at INTEGER,
          attempt_count INTEGER NOT NULL DEFAULT 0,
          next_retry_at INTEGER NOT NULL DEFAULT 0,
          last_error TEXT,
          UNIQUE(root_key, generation, platform_path_key)
        );
        CREATE INDEX IF NOT EXISTS codebase_discovery_dirs_claim_idx
          ON codebase_discovery_dirs(root_key, generation, state, next_retry_at, lease_expires_at);

        CREATE TABLE IF NOT EXISTS codebase_visited_targets(
          root_key TEXT NOT NULL,
          generation INTEGER NOT NULL,
          fs_identity_key TEXT NOT NULL,
          canonical_target TEXT NOT NULL,
          PRIMARY KEY(root_key, generation, fs_identity_key)
        );

        CREATE TABLE IF NOT EXISTS codebase_file_states(
          root_key TEXT NOT NULL,
          rel_path TEXT NOT NULL,
          raw_name_b64 TEXT,
          discovery_state TEXT NOT NULL CHECK (discovery_state IN ('discovered', 'ignored', 'excluded_by_policy', 'inaccessible', 'deleted')),
          search_state TEXT NOT NULL CHECK (search_state IN ('not_applicable', 'pending', 'indexed', 'live_only', 'failed')),
          semantic_state TEXT NOT NULL CHECK (semantic_state IN ('not_applicable', 'pending', 'embedded', 'partial', 'incompatible', 'failed')),
          last_seen_gen INTEGER NOT NULL,
          size_bytes INTEGER NOT NULL DEFAULT 0,
          mtime_ms INTEGER NOT NULL DEFAULT 0,
          content_sha256 TEXT,
          eligible_chunks INTEGER NOT NULL DEFAULT 0,
          embedded_chunks INTEGER NOT NULL DEFAULT 0,
          failed_chunks INTEGER NOT NULL DEFAULT 0,
          last_verified_at INTEGER,
          verification_method TEXT,
          verified_content_hash TEXT,
          last_access_error TEXT,
          updated_at INTEGER NOT NULL,
          PRIMARY KEY(root_key, rel_path)
        );
        CREATE INDEX IF NOT EXISTS codebase_file_states_cov_idx
          ON codebase_file_states(root_key, discovery_state, search_state, semantic_state);
        CREATE INDEX IF NOT EXISTS codebase_file_states_gen_idx
          ON codebase_file_states(root_key, last_seen_gen, discovery_state);

        CREATE TABLE IF NOT EXISTS codebase_index_generations(
          root_key TEXT NOT NULL,
          generation INTEGER NOT NULL,
          status TEXT NOT NULL CHECK (status IN ('staging', 'staged_verified', 'active', 'superseded', 'failed')),
          catalog_sha256 TEXT,
          total_docs INTEGER NOT NULL DEFAULT 0,
          updated_at INTEGER NOT NULL,
          PRIMARY KEY(root_key, generation)
        );

        CREATE TABLE IF NOT EXISTS codebase_reader_pins(
          reader_id TEXT PRIMARY KEY,
          root_key TEXT NOT NULL,
          generation INTEGER NOT NULL,
          pid INTEGER NOT NULL,
          expires_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS codebase_reader_pins_gen_idx
          ON codebase_reader_pins(root_key, generation, expires_at);
      `);
    },
  },
  {
    version: 20,
    description: "add semantic embedding compatibility metadata and covering indexes on codebase_chunks",
    up: (driver) => {
      const existingCols = new Set(
        (driver.database.prepare("PRAGMA table_info(codebase_chunks)").all() as Array<{ name: string }>).map(
          (col) => col.name,
        ),
      );
      const addCol = (colName: string, definition: string) => {
        if (!existingCols.has(colName)) {
          driver.database.exec(`ALTER TABLE codebase_chunks ADD COLUMN ${colName} ${definition};`);
        }
      };

      addCol("content_sha256", "TEXT");
      addCol("embedding_model_id", "TEXT");
      addCol("embedding_model_revision", "TEXT");
      addCol("embedding_dims", "INTEGER");
      addCol("preprocessing_fingerprint", "TEXT");
      addCol("chunking_version", "INTEGER NOT NULL DEFAULT 1");
      addCol(
        "embedding_status",
        "TEXT NOT NULL DEFAULT 'embedded' CHECK (embedding_status IN ('pending', 'embedded', 'incompatible', 'failed'))",
      );

      driver.database.exec(`
        CREATE INDEX IF NOT EXISTS codebase_chunks_compat_idx
          ON codebase_chunks(
            root_key,
            embedding_status,
            embedding_model_id,
            embedding_model_revision,
            embedding_dims,
            chunking_version,
            rel_path,
            chunk_id
          )
          WHERE vector_json IS NOT NULL;
      `);
    },
  },
];
