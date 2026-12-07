//! Tauri core: owns the progress database and (later) the keyring and local-service calls.
//! Learning logic stays in TypeScript (src/core); Rust only stores and fetches.

pub mod db;
pub mod progress;
pub mod review;

use rusqlite::Connection;
use serde::Serialize;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{Manager, State};

/// Folder for the database, recordings and snapshots: ~/.local/share/nihongo-ladder/
pub const DATA_DIR_NAME: &str = "nihongo-ladder";

pub struct AppState {
    conn: Mutex<Option<Connection>>,
    /// Why the database could not be opened, shown to Kyle instead of a crash.
    open_error: Option<String>,
    report: Option<db::OpenReport>,
    data_dir: PathBuf,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppStatus {
    data_dir: String,
    app_version: String,
    db: Option<db::OpenReport>,
    db_error: Option<String>,
}

fn with_conn<T>(state: &State<'_, AppState>, f: impl FnOnce(&Connection) -> db::Result<T>) -> Result<T, String> {
    let guard = state.conn.lock().map_err(|_| "database lock poisoned".to_string())?;
    match guard.as_ref() {
        Some(conn) => f(conn).map_err(|e| e.to_string()),
        None => Err(state.open_error.clone().unwrap_or_else(|| "database is not open".into())),
    }
}

#[tauri::command]
fn app_status(state: State<'_, AppState>, app: tauri::AppHandle) -> AppStatus {
    AppStatus {
        data_dir: state.data_dir.display().to_string(),
        app_version: app.package_info().version.to_string(),
        db: state.report.clone(),
        db_error: state.open_error.clone(),
    }
}

#[tauri::command]
fn profile_get(state: State<'_, AppState>) -> Result<db::Profile, String> {
    with_conn(&state, db::get_profile)
}

#[tauri::command]
fn profile_update(state: State<'_, AppState>, patch: db::ProfilePatch) -> Result<db::Profile, String> {
    with_conn(&state, |c| db::update_profile(c, &patch))
}

#[tauri::command]
fn cards_insert(state: State<'_, AppState>, cards: Vec<progress::NewCard>) -> Result<usize, String> {
    with_conn(&state, |c| progress::insert_cards(c, &cards))
}

#[tauri::command]
fn cards_states(state: State<'_, AppState>) -> Result<Vec<progress::CardState>, String> {
    with_conn(&state, progress::card_states)
}

#[tauri::command]
fn lessons_progress(state: State<'_, AppState>) -> Result<Vec<progress::LessonProgress>, String> {
    with_conn(&state, progress::lesson_progress)
}

#[tauri::command]
fn lesson_set_progress(state: State<'_, AppState>, lesson_id: String, status: String) -> Result<(), String> {
    with_conn(&state, |c| progress::set_lesson_progress(c, &lesson_id, &status))
}

#[tauri::command]
fn test_attempt_add(state: State<'_, AppState>, attempt: progress::TestAttempt) -> Result<(), String> {
    with_conn(&state, |c| progress::add_test_attempt(c, &attempt))
}

#[tauri::command]
fn test_attempts_list(state: State<'_, AppState>) -> Result<Vec<progress::TestAttempt>, String> {
    with_conn(&state, progress::test_attempts)
}

#[tauri::command]
fn cards_all(state: State<'_, AppState>) -> Result<Vec<review::CardRow>, String> {
    with_conn(&state, review::all_cards)
}

#[tauri::command]
fn cards_teach(state: State<'_, AppState>, cards: Vec<review::CardRow>) -> Result<usize, String> {
    with_conn(&state, |c| review::insert_card_rows(c, &cards))
}

#[tauri::command]
fn review_apply(state: State<'_, AppState>, card: review::CardRow, log: review::ReviewLog) -> Result<(), String> {
    with_conn(&state, |c| review::apply_review(c, &card, &log))
}

#[tauri::command]
fn card_set_flags(state: State<'_, AppState>, id: String, leech: Option<bool>, suspended: Option<bool>) -> Result<(), String> {
    with_conn(&state, |c| review::set_card_flags(c, &id, leech, suspended))
}

#[tauri::command]
fn review_logs_since(state: State<'_, AppState>, since: i64) -> Result<Vec<review::ReviewLog>, String> {
    with_conn(&state, |c| review::review_logs_since(c, since))
}

#[tauri::command]
fn study_session_start(state: State<'_, AppState>, minutes: i64, plan: serde_json::Value) -> Result<review::StudySession, String> {
    with_conn(&state, |c| review::start_session(c, minutes, &plan))
}

#[tauri::command]
fn study_session_update(state: State<'_, AppState>, id: i64, active_ms: i64, ended: bool) -> Result<(), String> {
    with_conn(&state, |c| review::update_session(c, id, active_ms, ended))
}

#[tauri::command]
fn study_sessions_since(state: State<'_, AppState>, since: i64) -> Result<Vec<review::StudySession>, String> {
    with_conn(&state, |c| review::sessions_since(c, since))
}

pub fn data_dir(app: &tauri::App) -> PathBuf {
    // Honour an override so tests and a second profile never touch the real data.
    if let Some(dir) = std::env::var_os("NIHONGO_LADDER_DATA_DIR") {
        return PathBuf::from(dir);
    }
    app.path()
        .data_dir()
        .map(|d| d.join(DATA_DIR_NAME))
        .unwrap_or_else(|_| PathBuf::from(DATA_DIR_NAME))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let dir = data_dir(app);
            let (conn, report, open_error) = match db::open(&dir) {
                Ok((conn, report)) => (Some(conn), Some(report), None),
                Err(e) => (None, None, Some(e.to_string())),
            };
            app.manage(AppState { conn: Mutex::new(conn), open_error, report, data_dir: dir });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            app_status,
            profile_get,
            profile_update,
            cards_insert,
            cards_states,
            lessons_progress,
            lesson_set_progress,
            test_attempt_add,
            test_attempts_list,
            cards_all,
            cards_teach,
            review_apply,
            card_set_flags,
            review_logs_since,
            study_session_start,
            study_session_update,
            study_sessions_since
        ])
        .run(tauri::generate_context!())
        .expect("error while running Nihongo Ladder");
}
