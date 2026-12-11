use rusqlite::Connection;

/// Schema migrations, applied in order. `PRAGMA user_version` holds how many have run.
/// Never edit a released migration: add a new one.
const MIGRATIONS: &[&str] = &[
    // 1: library
    "CREATE TABLE folders (
        id       INTEGER PRIMARY KEY,
        path     TEXT NOT NULL UNIQUE,
        added_at INTEGER NOT NULL
    );
    CREATE TABLE movies (
        id         INTEGER PRIMARY KEY,
        folder_id  INTEGER REFERENCES folders(id) ON DELETE CASCADE,
        path       TEXT NOT NULL UNIQUE,
        file_name  TEXT NOT NULL,
        extension  TEXT NOT NULL,
        size       INTEGER NOT NULL,
        title      TEXT NOT NULL,
        year       INTEGER,
        rating     INTEGER CHECK (rating BETWEEN 1 AND 10),
        genres     TEXT NOT NULL DEFAULT '[]',
        comment    TEXT NOT NULL DEFAULT '',
        missing    INTEGER NOT NULL DEFAULT 0,
        added_at   INTEGER NOT NULL
    );
    CREATE INDEX movies_folder ON movies(folder_id);",
    // 2: downloads and settings
    "CREATE TABLE downloads (
        id          INTEGER PRIMARY KEY,
        kind        TEXT NOT NULL,
        source      TEXT NOT NULL,
        dir         TEXT NOT NULL,
        name        TEXT,
        path        TEXT,
        status      TEXT NOT NULL,
        total       INTEGER,
        downloaded  INTEGER NOT NULL DEFAULT 0,
        error       TEXT,
        resume      TEXT,
        added_at    INTEGER NOT NULL,
        finished_at INTEGER
    );
    CREATE TABLE settings (
        key   TEXT PRIMARY KEY,
        value TEXT NOT NULL
    );",
    // 3: movie pictures (a frame from the film or the user's own image)
    "ALTER TABLE movies ADD COLUMN poster TEXT CHECK (poster IN ('frame', 'custom'));
    ALTER TABLE movies ADD COLUMN poster_version INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE movies ADD COLUMN poster_failed INTEGER NOT NULL DEFAULT 0;",
    // 4: details of series (episodes shown as one card); the key is computed by the UI
    "CREATE TABLE series (
        key     TEXT PRIMARY KEY,
        title   TEXT NOT NULL,
        year    INTEGER,
        rating  INTEGER CHECK (rating BETWEEN 1 AND 10),
        genres  TEXT NOT NULL DEFAULT '[]',
        comment TEXT NOT NULL DEFAULT ''
    );",
];

pub(crate) fn run(conn: &mut Connection) -> rusqlite::Result<()> {
    let done: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0))?;
    let done = usize::try_from(done).unwrap_or(0);
    for (i, sql) in MIGRATIONS.iter().enumerate().skip(done) {
        let tx = conn.transaction()?;
        tx.execute_batch(sql)?;
        tx.pragma_update(
            None,
            "user_version",
            i64::try_from(i + 1).unwrap_or(i64::MAX),
        )?;
        tx.commit()?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn migrations_are_idempotent() {
        let mut conn = Connection::open_in_memory().unwrap();
        run(&mut conn).unwrap();
        run(&mut conn).unwrap();
        let v: i64 = conn
            .query_row("PRAGMA user_version", [], |r| r.get(0))
            .unwrap();
        assert_eq!(usize::try_from(v).unwrap(), MIGRATIONS.len());
    }
}
