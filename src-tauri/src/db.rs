//! Progress database: one SQLite file, migrated forward, never wiped.
//!
//! The schema version is SQLite's `user_version`. Before any migration runs on a database
//! that already holds data, a consistent copy is written to `snapshots/` with `VACUUM INTO`.
//! A database from a newer app version is refused rather than touched.

use rusqlite::{params, Connection, OpenFlags, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

/// Migrations in order. Index + 1 is the schema version each one produces.
/// Never edit a shipped migration: add a new one.
pub const MIGRATIONS: &[(&str, &str)] = &[
    ("0001_initial", include_str!("../migrations/0001_initial.sql")),
    ("0002_track_ceilings", include_str!("../migrations/0002_track_ceilings.sql")),
    ("0003_study_sessions", include_str!("../migrations/0003_study_sessions.sql")),
];

pub const DB_FILE: &str = "progress.sqlite3";
pub const SNAPSHOT_DIR: &str = "snapshots";

#[derive(Debug, thiserror::Error)]
pub enum DbError {
    #[error("database error: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("file error: {0}")]
    Io(#[from] std::io::Error),
    #[error("bad stored JSON: {0}")]
    Json(#[from] serde_json::Error),
    #[error(
        "the progress database is version {found}, but this app only knows up to version {known}. \
         It was written by a newer Nihongo Ladder; update the app instead. Nothing was changed."
    )]
    TooNew { found: u32, known: u32 },
    #[error("invalid value: {0}")]
    Invalid(String),
}

impl Serialize for DbError {
    fn serialize<S: serde::Serializer>(&self, s: S) -> std::result::Result<S::Ok, S::Error> {
        s.serialize_str(&self.to_string())
    }
}

pub type Result<T> = std::result::Result<T, DbError>;

pub fn now_ms() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

pub fn latest_version() -> u32 {
    MIGRATIONS.len() as u32
}

fn user_version(conn: &Connection) -> Result<u32> {
    Ok(conn.query_row("PRAGMA user_version", [], |r| r.get::<_, u32>(0))?)
}

fn has_user_tables(conn: &Connection) -> Result<bool> {
    let n: i64 = conn.query_row(
        "SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
        [],
        |r| r.get(0),
    )?;
    Ok(n > 0)
}

/// What `open` did, for the status screen and the milestone demo.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OpenReport {
    pub path: String,
    pub from_version: u32,
    pub to_version: u32,
    pub snapshot: Option<String>,
}

/// Open (creating if needed) the database in `data_dir` and migrate it to the latest version.
pub fn open(data_dir: &Path) -> Result<(Connection, OpenReport)> {
    std::fs::create_dir_all(data_dir)?;
    let path = data_dir.join(DB_FILE);
    let mut conn = Connection::open_with_flags(
        &path,
        OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_CREATE | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )?;
    conn.pragma_update(None, "journal_mode", "WAL")?;
    conn.pragma_update(None, "foreign_keys", "ON")?;
    conn.busy_timeout(std::time::Duration::from_secs(5))?;
    let report = migrate(&mut conn, data_dir, &path)?;
    Ok((conn, report))
}

/// Apply pending migrations, snapshotting first if there is existing data.
pub fn migrate(conn: &mut Connection, data_dir: &Path, path: &Path) -> Result<OpenReport> {
    let from = user_version(conn)?;
    let known = latest_version();
    if from > known {
        return Err(DbError::TooNew { found: from, known });
    }
    let mut snapshot = None;
    if from < known && has_user_tables(conn)? {
        snapshot = Some(take_snapshot(conn, data_dir, from)?);
    }
    for (i, (name, sql)) in MIGRATIONS.iter().enumerate().skip(from as usize) {
        let version = i as u32 + 1;
        let tx = conn.transaction()?;
        tx.execute_batch(sql).map_err(|e| DbError::Invalid(format!("migration {name} failed: {e}")))?;
        tx.pragma_update(None, "user_version", version)?;
        tx.commit()?;
    }
    ensure_profile(conn)?;
    conn.execute("UPDATE profile SET schema_version = ?1 WHERE id = 1", params![known])?;
    Ok(OpenReport {
        path: path.display().to_string(),
        from_version: from,
        to_version: known,
        snapshot: snapshot.map(|p| p.display().to_string()),
    })
}

/// Write a consistent copy of the live database to `snapshots/`.
pub fn take_snapshot(conn: &Connection, data_dir: &Path, version: u32) -> Result<PathBuf> {
    let dir = data_dir.join(SNAPSHOT_DIR);
    std::fs::create_dir_all(&dir)?;
    let mut target = dir.join(format!("progress-v{version}-{}.sqlite3", now_ms()));
    let mut n = 1;
    while target.exists() {
        target = dir.join(format!("progress-v{version}-{}-{n}.sqlite3", now_ms()));
        n += 1;
    }
    conn.execute("VACUUM INTO ?1", params![target.display().to_string()])?;
    Ok(target)
}

fn ensure_profile(conn: &Connection) -> Result<()> {
    conn.execute(
        "INSERT OR IGNORE INTO profile (id, schema_version, created_at) VALUES (1, ?1, ?2)",
        params![latest_version(), now_ms()],
    )?;
    Ok(())
}

// ---------------------------------------------------------------------------
// Profile
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Profile {
    pub track_rungs: serde_json::Map<String, serde_json::Value>,
    pub track_ceilings: serde_json::Map<String, serde_json::Value>,
    pub placement: serde_json::Map<String, serde_json::Value>,
    pub daily_minutes: u32,
    pub online_mode: bool,
    pub settings: serde_json::Map<String, serde_json::Value>,
    pub schema_version: u32,
    pub placed: bool,
    pub created_at: i64,
}

/// Fields the front end may change. Online mode is not here: it gets its own confirmed
/// command in Milestone 8, so a settings save can never switch the network on.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfilePatch {
    pub track_rungs: Option<serde_json::Map<String, serde_json::Value>>,
    pub track_ceilings: Option<serde_json::Map<String, serde_json::Value>>,
    pub placement: Option<serde_json::Map<String, serde_json::Value>>,
    pub daily_minutes: Option<u32>,
    pub settings: Option<serde_json::Map<String, serde_json::Value>>,
    pub placed: Option<bool>,
}

fn json_object(text: String) -> Result<serde_json::Map<String, serde_json::Value>> {
    match serde_json::from_str::<serde_json::Value>(&text)? {
        serde_json::Value::Object(m) => Ok(m),
        _ => Err(DbError::Invalid("expected a JSON object".into())),
    }
}

pub fn get_profile(conn: &Connection) -> Result<Profile> {
    let row = conn
        .query_row(
            "SELECT track_rungs, daily_minutes, online_mode, settings, schema_version, placed, created_at, \
             track_ceilings, placement FROM profile WHERE id = 1",
            [],
            |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, u32>(1)?,
                    r.get::<_, bool>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, u32>(4)?,
                    r.get::<_, bool>(5)?,
                    r.get::<_, i64>(6)?,
                    r.get::<_, String>(7)?,
                    r.get::<_, String>(8)?,
                ))
            },
        )
        .optional()?
        .ok_or_else(|| DbError::Invalid("profile row missing".into()))?;
    Ok(Profile {
        track_rungs: json_object(row.0)?,
        track_ceilings: json_object(row.7)?,
        placement: json_object(row.8)?,
        daily_minutes: row.1,
        online_mode: row.2,
        settings: json_object(row.3)?,
        schema_version: row.4,
        placed: row.5,
        created_at: row.6,
    })
}

fn check_rungs(name: &str, rungs: &serde_json::Map<String, serde_json::Value>) -> Result<()> {
    for (track, v) in rungs {
        if !v.as_u64().is_some_and(|n| (1..=12).contains(&n)) {
            return Err(DbError::Invalid(format!("{name} for {track} must be 1 to 12")));
        }
    }
    Ok(())
}

/// Apply a patch atomically. A track may never sit above its ceiling (Placement rule 2).
pub fn update_profile(conn: &Connection, patch: &ProfilePatch) -> Result<Profile> {
    if let Some(m) = patch.daily_minutes {
        if ![15, 30, 60].contains(&m) {
            return Err(DbError::Invalid(format!("daily minutes must be 15, 30 or 60, not {m}")));
        }
    }
    if let Some(r) = &patch.track_rungs {
        check_rungs("rung", r)?;
    }
    if let Some(c) = &patch.track_ceilings {
        check_rungs("ceiling", c)?;
    }
    let current = get_profile(conn)?;
    let rungs = patch.track_rungs.as_ref().unwrap_or(&current.track_rungs);
    let ceilings = patch.track_ceilings.as_ref().unwrap_or(&current.track_ceilings);
    for (track, v) in rungs {
        if let (Some(rung), Some(ceiling)) = (v.as_u64(), ceilings.get(track).and_then(|c| c.as_u64())) {
            if rung > ceiling {
                return Err(DbError::Invalid(format!(
                    "{track} cannot be moved above Rung {ceiling}; pass its gate test to climb"
                )));
            }
        }
    }
    let tx = conn.unchecked_transaction()?;
    if let Some(m) = patch.daily_minutes {
        tx.execute("UPDATE profile SET daily_minutes = ?1 WHERE id = 1", params![m])?;
    }
    if let Some(r) = &patch.track_rungs {
        tx.execute("UPDATE profile SET track_rungs = ?1 WHERE id = 1", params![serde_json::to_string(r)?])?;
    }
    if let Some(c) = &patch.track_ceilings {
        tx.execute("UPDATE profile SET track_ceilings = ?1 WHERE id = 1", params![serde_json::to_string(c)?])?;
    }
    if let Some(p) = &patch.placement {
        tx.execute("UPDATE profile SET placement = ?1 WHERE id = 1", params![serde_json::to_string(p)?])?;
    }
    if let Some(settings) = &patch.settings {
        tx.execute("UPDATE profile SET settings = ?1 WHERE id = 1", params![serde_json::to_string(settings)?])?;
    }
    if let Some(placed) = patch.placed {
        tx.execute("UPDATE profile SET placed = ?1 WHERE id = 1", params![placed])?;
    }
    tx.commit()?;
    get_profile(conn)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tables(conn: &Connection) -> Vec<String> {
        let mut stmt = conn
            .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
            .unwrap();
        stmt.query_map([], |r| r.get(0)).unwrap().map(|r| r.unwrap()).collect()
    }

    #[test]
    fn fresh_database_gets_every_table_and_a_profile() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, report) = open(dir.path()).unwrap();
        assert_eq!(report.from_version, 0);
        assert_eq!(report.to_version, latest_version());
        assert!(report.snapshot.is_none(), "an empty database needs no snapshot");
        assert_eq!(
            tables(&conn),
            vec![
                "cards",
                "journal",
                "lesson_progress",
                "profile",
                "recordings",
                "review_log",
                "study_sessions",
                "test_attempts",
                "tutor_chats"
            ]
        );
        let p = get_profile(&conn).unwrap();
        assert_eq!(p.daily_minutes, 30);
        assert!(!p.online_mode, "Online mode is off by default");
        assert_eq!(p.schema_version, latest_version());
    }

    #[test]
    fn reopening_keeps_progress() {
        let dir = tempfile::tempdir().unwrap();
        {
            let (conn, _) = open(dir.path()).unwrap();
            update_profile(&conn, &ProfilePatch { daily_minutes: Some(60), ..Default::default() }).unwrap();
        }
        let (conn, report) = open(dir.path()).unwrap();
        assert_eq!(report.from_version, latest_version());
        assert!(report.snapshot.is_none(), "no migration ran, so no snapshot");
        assert_eq!(get_profile(&conn).unwrap().daily_minutes, 60);
    }

    #[test]
    fn existing_data_is_snapshotted_before_migrating() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(DB_FILE);
        {
            // Simulate an older database: some data, user_version 0.
            let conn = Connection::open(&path).unwrap();
            conn.execute_batch("CREATE TABLE legacy (x INTEGER); INSERT INTO legacy VALUES (42);").unwrap();
        }
        let (_conn, report) = open(dir.path()).unwrap();
        let snap = report.snapshot.expect("snapshot taken");
        let copy = Connection::open(&snap).unwrap();
        let x: i64 = copy.query_row("SELECT x FROM legacy", [], |r| r.get(0)).unwrap();
        assert_eq!(x, 42);
    }

    #[test]
    fn version_1_database_migrates_forward_keeping_progress() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(DB_FILE);
        {
            // Build a real v1 database with progress in it.
            let mut conn = Connection::open(&path).unwrap();
            let tx = conn.transaction().unwrap();
            tx.execute_batch(MIGRATIONS[0].1).unwrap();
            tx.pragma_update(None, "user_version", 1).unwrap();
            tx.commit().unwrap();
            conn.execute(
                "INSERT INTO profile (id, track_rungs, daily_minutes, schema_version, created_at) VALUES (1, '{\"grammar\":6}', 60, 1, 0)",
                [],
            )
            .unwrap();
        }
        let (conn, report) = open(dir.path()).unwrap();
        assert_eq!((report.from_version, report.to_version), (1, latest_version()));
        assert!(report.snapshot.is_some(), "snapshot taken before migrating");
        let p = get_profile(&conn).unwrap();
        assert_eq!(p.daily_minutes, 60);
        assert_eq!(p.track_rungs.get("grammar").and_then(|v| v.as_u64()), Some(6));
        assert!(p.track_ceilings.is_empty());
    }

    #[test]
    fn newer_database_is_refused_untouched() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(DB_FILE);
        {
            let conn = Connection::open(&path).unwrap();
            conn.execute_batch("CREATE TABLE future (x); PRAGMA user_version = 999;").unwrap();
        }
        let err = open(dir.path()).unwrap_err();
        assert!(matches!(err, DbError::TooNew { found: 999, .. }));
        let conn = Connection::open(&path).unwrap();
        assert_eq!(user_version(&conn).unwrap(), 999);
        assert_eq!(tables(&conn), vec!["future"]);
    }

    #[test]
    fn profile_patch_is_validated() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _) = open(dir.path()).unwrap();
        assert!(update_profile(&conn, &ProfilePatch { daily_minutes: Some(45), ..Default::default() }).is_err());
        let mut rungs = serde_json::Map::new();
        rungs.insert("kanji".into(), 13.into());
        assert!(update_profile(&conn, &ProfilePatch { track_rungs: Some(rungs), ..Default::default() }).is_err());
        let mut rungs = serde_json::Map::new();
        rungs.insert("kanji".into(), 2.into());
        rungs.insert("grammar".into(), 6.into());
        let p = update_profile(&conn, &ProfilePatch { track_rungs: Some(rungs.clone()), ..Default::default() }).unwrap();
        assert_eq!(p.track_rungs, rungs);
    }

    #[test]
    fn a_track_never_goes_above_its_ceiling() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _) = open(dir.path()).unwrap();
        let map = |n: u64| {
            let mut m = serde_json::Map::new();
            m.insert("grammar".into(), n.into());
            m
        };
        // Placement sets rung and ceiling together.
        update_profile(&conn, &ProfilePatch { track_rungs: Some(map(6)), track_ceilings: Some(map(6)), ..Default::default() }).unwrap();
        // Lower is fine, back up to the ceiling is fine.
        update_profile(&conn, &ProfilePatch { track_rungs: Some(map(4)), ..Default::default() }).unwrap();
        update_profile(&conn, &ProfilePatch { track_rungs: Some(map(6)), ..Default::default() }).unwrap();
        // Higher is refused and nothing changes.
        let err = update_profile(&conn, &ProfilePatch { track_rungs: Some(map(7)), daily_minutes: Some(60), ..Default::default() })
            .unwrap_err();
        assert!(err.to_string().contains("cannot be moved above Rung 6"));
        let p = get_profile(&conn).unwrap();
        assert_eq!(p.track_rungs, map(6));
        assert_eq!(p.daily_minutes, 30, "a refused patch changes nothing");
    }

    #[test]
    fn migrations_are_numbered_in_order() {
        for (i, (name, _)) in MIGRATIONS.iter().enumerate() {
            assert!(name.starts_with(&format!("{:04}_", i + 1)), "{name} is out of order");
        }
    }
}
