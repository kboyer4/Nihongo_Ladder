//! Reviews and study sessions. Scheduling is decided in TypeScript (ts-fsrs); Rust stores
//! each review atomically (card update + log row) so a crash never leaves them out of step.

use crate::db::{now_ms, DbError, Result};
use rusqlite::{params, Connection, OptionalExtension, Row};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CardRow {
    pub id: String,
    pub item_id: String,
    pub card_type: String,
    pub due: i64,
    pub stability: f64,
    pub difficulty: f64,
    pub elapsed_days: i64,
    pub scheduled_days: i64,
    pub learning_steps: i64,
    pub reps: i64,
    pub lapses: i64,
    pub state: i64,
    pub last_review: Option<i64>,
    pub origin: String,
    pub suspended: bool,
    pub leech: bool,
}

const CARD_COLUMNS: &str = "id, item_id, card_type, due, stability, difficulty, elapsed_days, scheduled_days, \
     learning_steps, reps, lapses, state, last_review, origin, suspended, leech";

fn card_from_row(r: &Row<'_>) -> rusqlite::Result<CardRow> {
    Ok(CardRow {
        id: r.get(0)?,
        item_id: r.get(1)?,
        card_type: r.get(2)?,
        due: r.get(3)?,
        stability: r.get(4)?,
        difficulty: r.get(5)?,
        elapsed_days: r.get(6)?,
        scheduled_days: r.get(7)?,
        learning_steps: r.get(8)?,
        reps: r.get(9)?,
        lapses: r.get(10)?,
        state: r.get(11)?,
        last_review: r.get(12)?,
        origin: r.get(13)?,
        suspended: r.get(14)?,
        leech: r.get(15)?,
    })
}

/// Every card with its full FSRS state (the session builder filters due cards itself).
pub fn all_cards(conn: &Connection) -> Result<Vec<CardRow>> {
    let mut stmt = conn.prepare(&format!("SELECT {CARD_COLUMNS} FROM cards ORDER BY id"))?;
    let rows = stmt.query_map([], card_from_row)?;
    Ok(rows.collect::<std::result::Result<_, _>>()?)
}

pub fn get_card(conn: &Connection, id: &str) -> Result<Option<CardRow>> {
    Ok(conn
        .query_row(&format!("SELECT {CARD_COLUMNS} FROM cards WHERE id = ?1"), params![id], card_from_row)
        .optional()?)
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ReviewLog {
    pub card_id: String,
    pub rating: i64,
    pub answer: Option<String>,
    pub correct: bool,
    pub elapsed_ms: i64,
    pub state_before: i64,
    pub due_before: i64,
    pub stability_before: f64,
    pub difficulty_before: f64,
    pub reviewed_at: i64,
}

fn check_card(card: &CardRow) -> Result<()> {
    if card.id != format!("{}:{}", card.item_id, card.card_type) {
        return Err(DbError::Invalid(format!("card id {} must be <itemId>:<cardType>", card.id)));
    }
    if card.origin != "taught" && card.origin != "verify" {
        return Err(DbError::Invalid(format!("unknown card origin {}", card.origin)));
    }
    if !(0..=3).contains(&card.state) {
        return Err(DbError::Invalid(format!("unknown FSRS state {}", card.state)));
    }
    if !card.stability.is_finite() || !card.difficulty.is_finite() {
        return Err(DbError::Invalid("stability and difficulty must be numbers".into()));
    }
    Ok(())
}

/// Store one answered review: the card's new state and its log row, in one transaction.
/// The card must exist and must still be in the state the review started from.
pub fn apply_review(conn: &Connection, card: &CardRow, log: &ReviewLog) -> Result<()> {
    check_card(card)?;
    if log.card_id != card.id {
        return Err(DbError::Invalid(format!("log is for {} but the card is {}", log.card_id, card.id)));
    }
    if !(1..=4).contains(&log.rating) {
        return Err(DbError::Invalid(format!("rating {} is not Again, Hard, Good or Easy", log.rating)));
    }
    let tx = conn.unchecked_transaction()?;
    let current = get_card(&tx, &card.id)?.ok_or_else(|| DbError::Invalid(format!("no card {}", card.id)))?;
    if current.state != log.state_before || current.due != log.due_before {
        return Err(DbError::Invalid(format!(
            "card {} changed since this review started (another window?); nothing was saved",
            card.id
        )));
    }
    tx.execute(
        "UPDATE cards SET due = ?2, stability = ?3, difficulty = ?4, elapsed_days = ?5, scheduled_days = ?6, \
         learning_steps = ?7, reps = ?8, lapses = ?9, state = ?10, last_review = ?11, origin = ?12, leech = ?13 \
         WHERE id = ?1",
        params![
            card.id,
            card.due,
            card.stability,
            card.difficulty,
            card.elapsed_days,
            card.scheduled_days,
            card.learning_steps,
            card.reps,
            card.lapses,
            card.state,
            card.last_review,
            card.origin,
            card.leech
        ],
    )?;
    tx.execute(
        "INSERT INTO review_log (card_id, rating, answer, correct, elapsed_ms, state_before, due_before, \
         stability_before, difficulty_before, reviewed_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
        params![
            log.card_id,
            log.rating,
            log.answer,
            log.correct,
            log.elapsed_ms,
            log.state_before,
            log.due_before,
            log.stability_before,
            log.difficulty_before,
            log.reviewed_at
        ],
    )?;
    tx.commit()?;
    Ok(())
}

/// Insert newly taught cards in full FSRS form (skipping ones that exist).
pub fn insert_card_rows(conn: &Connection, cards: &[CardRow]) -> Result<usize> {
    let tx = conn.unchecked_transaction()?;
    let mut n = 0;
    {
        let mut stmt = tx.prepare(&format!(
            "INSERT OR IGNORE INTO cards ({CARD_COLUMNS}, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17)"
        ))?;
        let now = now_ms();
        for c in cards {
            check_card(c)?;
            n += stmt.execute(params![
                c.id,
                c.item_id,
                c.card_type,
                c.due,
                c.stability,
                c.difficulty,
                c.elapsed_days,
                c.scheduled_days,
                c.learning_steps,
                c.reps,
                c.lapses,
                c.state,
                c.last_review,
                c.origin,
                c.suspended,
                c.leech,
                now
            ])?;
        }
    }
    tx.commit()?;
    Ok(n)
}

/// Move a card into or out of the tough items deck, or suspend it.
pub fn set_card_flags(conn: &Connection, id: &str, leech: Option<bool>, suspended: Option<bool>) -> Result<()> {
    let n = conn.execute(
        "UPDATE cards SET leech = COALESCE(?2, leech), suspended = COALESCE(?3, suspended) WHERE id = ?1",
        params![id, leech, suspended],
    )?;
    if n == 0 {
        return Err(DbError::Invalid(format!("no card {id}")));
    }
    Ok(())
}

pub fn review_logs_since(conn: &Connection, since: i64) -> Result<Vec<ReviewLog>> {
    let mut stmt = conn.prepare(
        "SELECT card_id, rating, answer, correct, elapsed_ms, state_before, due_before, stability_before, \
         difficulty_before, reviewed_at FROM review_log WHERE reviewed_at >= ?1 ORDER BY reviewed_at, id",
    )?;
    let rows = stmt.query_map(params![since], |r| {
        Ok(ReviewLog {
            card_id: r.get(0)?,
            rating: r.get(1)?,
            answer: r.get(2)?,
            correct: r.get(3)?,
            elapsed_ms: r.get(4)?,
            state_before: r.get(5)?,
            due_before: r.get(6)?,
            stability_before: r.get(7)?,
            difficulty_before: r.get(8)?,
            reviewed_at: r.get(9)?,
        })
    })?;
    Ok(rows.collect::<std::result::Result<_, _>>()?)
}

// ---------------------------------------------------------------------------
// Study sessions
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct StudySession {
    pub id: i64,
    pub started_at: i64,
    pub ended_at: Option<i64>,
    pub minutes_planned: i64,
    pub active_ms: i64,
    pub plan: serde_json::Value,
}

pub fn start_session(conn: &Connection, minutes_planned: i64, plan: &serde_json::Value) -> Result<StudySession> {
    if ![15, 30, 60].contains(&minutes_planned) {
        return Err(DbError::Invalid(format!("session length must be 15, 30 or 60 minutes, not {minutes_planned}")));
    }
    let started_at = now_ms();
    conn.execute(
        "INSERT INTO study_sessions (started_at, minutes_planned, plan) VALUES (?1, ?2, ?3)",
        params![started_at, minutes_planned, serde_json::to_string(plan)?],
    )?;
    Ok(StudySession {
        id: conn.last_insert_rowid(),
        started_at,
        ended_at: None,
        minutes_planned,
        active_ms: 0,
        plan: plan.clone(),
    })
}

/// Record active study time (never decreases) and, when finished, the end time.
pub fn update_session(conn: &Connection, id: i64, active_ms: i64, ended: bool) -> Result<()> {
    if active_ms < 0 {
        return Err(DbError::Invalid("active time cannot be negative".into()));
    }
    let n = conn.execute(
        "UPDATE study_sessions SET active_ms = MAX(active_ms, ?2), ended_at = CASE WHEN ?3 THEN COALESCE(ended_at, ?4) ELSE ended_at END WHERE id = ?1",
        params![id, active_ms, ended, now_ms()],
    )?;
    if n == 0 {
        return Err(DbError::Invalid(format!("no study session {id}")));
    }
    Ok(())
}

pub fn sessions_since(conn: &Connection, since: i64) -> Result<Vec<StudySession>> {
    let mut stmt = conn.prepare(
        "SELECT id, started_at, ended_at, minutes_planned, active_ms, plan FROM study_sessions WHERE started_at >= ?1 ORDER BY started_at",
    )?;
    let rows = stmt.query_map(params![since], |r| {
        Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get::<_, String>(5)?))
    })?;
    let mut out = Vec::new();
    for row in rows {
        let (id, started_at, ended_at, minutes_planned, active_ms, plan) = row?;
        out.push(StudySession { id, started_at, ended_at, minutes_planned, active_ms, plan: serde_json::from_str(&plan)? });
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::open;

    fn new_card(id: &str) -> CardRow {
        let (item, ty) = id.split_once(':').unwrap();
        CardRow {
            id: id.into(),
            item_id: item.into(),
            card_type: ty.into(),
            due: 1000,
            stability: 0.0,
            difficulty: 0.0,
            elapsed_days: 0,
            scheduled_days: 0,
            learning_steps: 0,
            reps: 0,
            lapses: 0,
            state: 0,
            last_review: None,
            origin: "taught".into(),
            suspended: false,
            leech: false,
        }
    }

    fn log_for(card: &CardRow, rating: i64, at: i64) -> ReviewLog {
        ReviewLog {
            card_id: card.id.clone(),
            rating,
            answer: Some("たべる".into()),
            correct: rating > 1,
            elapsed_ms: 4200,
            state_before: card.state,
            due_before: card.due,
            stability_before: card.stability,
            difficulty_before: card.difficulty,
            reviewed_at: at,
        }
    }

    #[test]
    fn a_review_updates_the_card_and_logs_it_together() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _) = open(dir.path()).unwrap();
        let before = new_card("word-taberu:en-ja");
        assert_eq!(insert_card_rows(&conn, &[before.clone()]).unwrap(), 1);
        assert_eq!(insert_card_rows(&conn, &[before.clone()]).unwrap(), 0, "taught cards are inserted once");
        let mut after = before.clone();
        after.state = 1;
        after.due = 61_000;
        after.reps = 1;
        after.stability = 2.3;
        after.difficulty = 5.1;
        after.last_review = Some(1000);
        apply_review(&conn, &after, &log_for(&before, 3, 1000)).unwrap();
        assert_eq!(all_cards(&conn).unwrap(), vec![after.clone()]);
        let logs = review_logs_since(&conn, 0).unwrap();
        assert_eq!(logs, vec![log_for(&before, 3, 1000)]);
        assert!(review_logs_since(&conn, 1001).unwrap().is_empty());
    }

    #[test]
    fn a_stale_or_malformed_review_saves_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _) = open(dir.path()).unwrap();
        let before = new_card("word-a:ja-en");
        insert_card_rows(&conn, &[before.clone()]).unwrap();
        let mut after = before.clone();
        after.state = 1;
        // Started from a different state than the stored card: refused.
        let mut stale = log_for(&before, 3, 5);
        stale.due_before = 999;
        assert!(apply_review(&conn, &after, &stale).is_err());
        // Bad rating, wrong card, unknown card: refused.
        assert!(apply_review(&conn, &after, &log_for(&before, 5, 5)).is_err());
        let other = new_card("word-b:ja-en");
        assert!(apply_review(&conn, &after, &log_for(&other, 3, 5)).is_err());
        assert!(apply_review(&conn, &other, &log_for(&other, 3, 5)).is_err());
        assert_eq!(all_cards(&conn).unwrap(), vec![before]);
        assert!(review_logs_since(&conn, 0).unwrap().is_empty());
    }

    #[test]
    fn leech_and_suspend_flags() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _) = open(dir.path()).unwrap();
        insert_card_rows(&conn, &[new_card("kanji-a:meaning")]).unwrap();
        set_card_flags(&conn, "kanji-a:meaning", Some(true), None).unwrap();
        let c = get_card(&conn, "kanji-a:meaning").unwrap().unwrap();
        assert!(c.leech && !c.suspended);
        set_card_flags(&conn, "kanji-a:meaning", Some(false), Some(true)).unwrap();
        let c = get_card(&conn, "kanji-a:meaning").unwrap().unwrap();
        assert!(!c.leech && c.suspended);
        assert!(set_card_flags(&conn, "kanji-zzz:meaning", Some(true), None).is_err());
    }

    #[test]
    fn study_sessions_record_time_studied() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _) = open(dir.path()).unwrap();
        let plan = serde_json::json!({ "reviews": ["word-a:ja-en"] });
        let s = start_session(&conn, 30, &plan).unwrap();
        update_session(&conn, s.id, 60_000, false).unwrap();
        update_session(&conn, s.id, 30_000, false).unwrap();
        update_session(&conn, s.id, 90_000, true).unwrap();
        let all = sessions_since(&conn, 0).unwrap();
        assert_eq!(all.len(), 1);
        assert_eq!(all[0].active_ms, 90_000, "active time never goes down");
        assert!(all[0].ended_at.is_some());
        assert_eq!(all[0].plan, plan);
        assert!(start_session(&conn, 45, &plan).is_err());
        assert!(update_session(&conn, 99, 1, true).is_err());
    }
}
