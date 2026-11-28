use std::path::Path;

use anyhow::Result;
use chrono::Utc;
use parking_lot::Mutex;
use protocol::Message;
use rusqlite::{params, Connection};

pub struct EpisodicStore {
    conn: Mutex<Connection>,
}

impl EpisodicStore {
    pub fn open(db_path: &Path) -> Result<Self> {
        let conn = Connection::open(db_path)?;
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS agent_sessions (
                session_id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS agent_messages (
                id TEXT PRIMARY KEY,
                session_id TEXT NOT NULL,
                seq INTEGER NOT NULL,
                payload_json TEXT NOT NULL,
                created_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_agent_messages_session ON agent_messages(session_id, seq);",
        )?;
        Ok(Self {
            conn: Mutex::new(conn),
        })
    }

    pub fn append_message(&self, session_id: &str, seq: i64, msg: &Message) -> Result<()> {
        let now = Utc::now().to_rfc3339();
        let json = serde_json::to_string(msg)?;
        let conn = self.conn.lock();
        conn.execute(
            "INSERT OR IGNORE INTO agent_sessions(session_id, title, created_at, updated_at) VALUES(?1, ?2, ?3, ?3)",
            params![session_id, "Rust Agent Session", now],
        )?;
        conn.execute(
            "INSERT OR REPLACE INTO agent_messages(id, session_id, seq, payload_json, created_at) VALUES(?1, ?2, ?3, ?4, ?5)",
            params![msg.id.to_string(), session_id, seq, json, now],
        )?;
        conn.execute(
            "UPDATE agent_sessions SET updated_at = ?2 WHERE session_id = ?1",
            params![session_id, now],
        )?;
        Ok(())
    }

    pub fn load_session(&self, session_id: &str) -> Result<Vec<Message>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(
            "SELECT payload_json FROM agent_messages WHERE session_id = ?1 ORDER BY seq ASC",
        )?;
        let rows = stmt.query_map(params![session_id], |r| r.get::<_, String>(0))?;
        let mut out = Vec::new();
        for row in rows {
            if let Ok(raw) = row {
                if let Ok(msg) = serde_json::from_str::<Message>(&raw) {
                    out.push(msg);
                }
            }
        }
        Ok(out)
    }

    pub fn list_sessions(&self, limit: usize) -> Result<Vec<(String, String, String)>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(
            "SELECT session_id, title, updated_at FROM agent_sessions ORDER BY updated_at DESC LIMIT ?1",
        )?;
        let rows = stmt.query_map(params![limit as i64], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?))
        })?;
        let mut out = Vec::new();
        for r in rows.flatten() {
            out.push(r);
        }
        Ok(out)
    }
}
