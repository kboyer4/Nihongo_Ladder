//! Cards, lesson progress and test attempts. The front end decides what to store
//! (learning logic lives in TypeScript); these functions only store and fetch.

use crate::db::{now_ms, DbError, Result};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct NewCard {
    pub id: String,
    pub item_id: String,
    pub card_type: String,
    pub due: i64,
    pub stability: f64,
    pub difficulty: f64,
    pub scheduled_days: i64,
    pub reps: i64,
    pub state: i64,
    pub last_review: Option<i64>,
    pub origin: String,
}

/// Insert cards, skipping any that already exist (so planning verify cards is idempotent).
/// Returns how many were new.
pub fn insert_cards(conn: &Connection, cards: &[NewCard]) -> Result<usize> {
    let tx = conn.unchecked_transaction()?;
    let mut inserted = 0;
    {
        let mut stmt = tx.prepare(
            "INSERT OR IGNORE INTO cards (id, item_id, card_type, due, stability, difficulty, scheduled_days, reps, state, \
             last_review, origin, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
        )?;
        let now = now_ms();
        for c in cards {
            if c.id != format!("{}:{}", c.item_id, c.card_type) {
                return Err(DbError::Invalid(format!("card id {} must be <itemId>:<cardType>", c.id)));
            }
            if c.origin != "taught" && c.origin != "verify" {
                return Err(DbError::Invalid(format!("unknown card origin {}", c.origin)));
            }
            inserted += stmt.execute(params![
                c.id, c.item_id, c.card_type, c.due, c.stability, c.difficulty, c.scheduled_days, c.reps, c.state,
                c.last_review, c.origin, now
            ])?;
        }
    }
    tx.commit()?;
    Ok(inserted)
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CardState {
    pub id: String,
    pub state: i64,
    pub origin: String,
    pub due: i64,
}

/// Compact state of every card (ids, FSRS state, origin, due) for gate checks and planning.
pub fn card_states(conn: &Connection) -> Result<Vec<CardState>> {
    let mut stmt = conn.prepare("SELECT id, state, origin, due FROM cards ORDER BY id")?;
    let rows = stmt.query_map([], |r| Ok(CardState { id: r.get(0)?, state: r.get(1)?, origin: r.get(2)?, due: r.get(3)? }))?;
    Ok(rows.collect::<std::result::Result<_, _>>()?)
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LessonProgress {
    pub lesson_id: String,
    pub status: String,
    pub completed_at: Option<i64>,
}

pub fn lesson_progress(conn: &Connection) -> Result<Vec<LessonProgress>> {
    let mut stmt = conn.prepare("SELECT lesson_id, status, completed_at FROM lesson_progress ORDER BY lesson_id")?;
    let rows = stmt.query_map([], |r| Ok(LessonProgress { lesson_id: r.get(0)?, status: r.get(1)?, completed_at: r.get(2)? }))?;
    Ok(rows.collect::<std::result::Result<_, _>>()?)
}

pub fn set_lesson_progress(conn: &Connection, lesson_id: &str, status: &str) -> Result<()> {
    let completed_at = match status {
        "completed" => Some(now_ms()),
        "started" => None,
        other => return Err(DbError::Invalid(format!("unknown lesson status {other}"))),
    };
    // A completed lesson never goes back to "started".
    conn.execute(
        "INSERT INTO lesson_progress (lesson_id, status, completed_at) VALUES (?1, ?2, ?3) \
         ON CONFLICT (lesson_id) DO UPDATE SET status = excluded.status, completed_at = excluded.completed_at \
         WHERE lesson_progress.status <> 'completed'",
        params![lesson_id, status, completed_at],
    )?;
    Ok(())
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TestAttempt {
    pub test_id: String,
    pub track: Option<String>,
    pub scores_by_skill: serde_json::Map<String, serde_json::Value>,
    pub cefr_band: Option<String>,
    pub passed: bool,
    pub taken_at: i64,
}

pub fn add_test_attempt(conn: &Connection, a: &TestAttempt) -> Result<()> {
    conn.execute(
        "INSERT INTO test_attempts (test_id, track, scores_by_skill, cefr_band, passed, taken_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![a.test_id, a.track, serde_json::to_string(&a.scores_by_skill)?, a.cefr_band, a.passed, a.taken_at],
    )?;
    Ok(())
}

pub fn test_attempts(conn: &Connection) -> Result<Vec<TestAttempt>> {
    let mut stmt =
        conn.prepare("SELECT test_id, track, scores_by_skill, cefr_band, passed, taken_at FROM test_attempts ORDER BY taken_at")?;
    let rows = stmt.query_map([], |r| {
        Ok((r.get::<_, String>(0)?, r.get(1)?, r.get::<_, String>(2)?, r.get(3)?, r.get(4)?, r.get(5)?))
    })?;
    let mut out = Vec::new();
    for row in rows {
        let (test_id, track, scores, cefr_band, passed, taken_at) = row?;
        let scores_by_skill = match serde_json::from_str(&scores)? {
            serde_json::Value::Object(m) => m,
            _ => return Err(DbError::Invalid("scores_by_skill is not an object".into())),
        };
        out.push(TestAttempt { test_id, track, scores_by_skill, cefr_band, passed, taken_at });
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::open;

    fn card(id: &str, origin: &str) -> NewCard {
        let (item, ty) = id.split_once(':').unwrap();
        NewCard {
            id: id.into(),
            item_id: item.into(),
            card_type: ty.into(),
            due: 1000,
            stability: 21.0,
            difficulty: 5.0,
            scheduled_days: 21,
            reps: 1,
            state: 2,
            last_review: Some(0),
            origin: origin.into(),
        }
    }

    #[test]
    fn inserting_cards_is_idempotent() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _) = open(dir.path()).unwrap();
        let cards = vec![card("word-1:ja-en", "verify"), card("word-1:en-ja", "verify")];
        assert_eq!(insert_cards(&conn, &cards).unwrap(), 2);
        assert_eq!(insert_cards(&conn, &cards).unwrap(), 0);
        let states = card_states(&conn).unwrap();
        assert_eq!(states.len(), 2);
        assert_eq!(states[0], CardState { id: "word-1:en-ja".into(), state: 2, origin: "verify".into(), due: 1000 });
    }

    #[test]
    fn malformed_cards_are_refused_as_a_batch() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _) = open(dir.path()).unwrap();
        let mut bad = card("word-1:ja-en", "verify");
        bad.id = "word-2:ja-en".into();
        assert!(insert_cards(&conn, &[card("word-1:en-ja", "taught"), bad]).is_err());
        assert!(insert_cards(&conn, &[card("word-3:en-ja", "placed")]).is_err());
        assert!(card_states(&conn).unwrap().is_empty(), "nothing from a refused batch is stored");
    }

    #[test]
    fn completed_lessons_stay_completed() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _) = open(dir.path()).unwrap();
        set_lesson_progress(&conn, "lesson-a", "started").unwrap();
        set_lesson_progress(&conn, "lesson-a", "completed").unwrap();
        set_lesson_progress(&conn, "lesson-a", "started").unwrap();
        let p = lesson_progress(&conn).unwrap();
        assert_eq!(p[0].status, "completed");
        assert!(p[0].completed_at.is_some());
        assert!(set_lesson_progress(&conn, "lesson-b", "skipped").is_err());
    }

    #[test]
    fn test_attempts_round_trip() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _) = open(dir.path()).unwrap();
        let mut scores = serde_json::Map::new();
        scores.insert("grammar".into(), 0.9.into());
        let a = TestAttempt {
            test_id: "test-r6-grammar-gate".into(),
            track: Some("grammar".into()),
            scores_by_skill: scores,
            cefr_band: Some("B1".into()),
            passed: true,
            taken_at: 42,
        };
        add_test_attempt(&conn, &a).unwrap();
        assert_eq!(test_attempts(&conn).unwrap(), vec![a]);
    }
}
