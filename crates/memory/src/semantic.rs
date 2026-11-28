use std::path::Path;

use anyhow::Result;
use chrono::Utc;
use parking_lot::Mutex;
use rusqlite::{params, Connection};

pub struct SemanticMemory {
    conn: Mutex<Connection>,
}

impl SemanticMemory {
    pub fn open(db_path: &Path) -> Result<Self> {
        let conn = Connection::open(db_path)?;
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS semantic_memories (
                key TEXT PRIMARY KEY,
                scope TEXT NOT NULL,
                content TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );",
        )?;
        Ok(Self {
            conn: Mutex::new(conn),
        })
    }

    pub fn upsert(&self, key: &str, scope: &str, content: &str) -> Result<()> {
        let now = Utc::now().to_rfc3339();
        self.conn.lock().execute(
            "INSERT OR REPLACE INTO semantic_memories(key, scope, content, updated_at) VALUES(?1, ?2, ?3, ?4)",
            params![key, scope, content, now],
        )?;
        Ok(())
    }

    pub fn load_relevant(&self, scope: &str, limit: usize) -> Result<Vec<String>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(
            "SELECT content FROM semantic_memories WHERE scope = ?1 OR scope = 'global' ORDER BY updated_at DESC LIMIT ?2",
        )?;
        let rows = stmt.query_map(params![scope, limit as i64], |r| r.get::<_, String>(0))?;
        Ok(rows.flatten().collect())
    }
}
