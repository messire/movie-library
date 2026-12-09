use rusqlite::{OptionalExtension, params};

use crate::{Db, Result};

impl Db {
    /// A stored setting, as text.
    pub fn setting(&self, key: &str) -> Result<Option<String>> {
        Ok(self
            .conn()
            .query_row("SELECT value FROM settings WHERE key = ?1", [key], |r| {
                r.get(0)
            })
            .optional()?)
    }

    pub fn set_setting(&self, key: &str, value: &str) -> Result<()> {
        self.conn().execute(
            "INSERT INTO settings (key, value) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![key, value],
        )?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use crate::Db;

    #[test]
    fn stores_and_overwrites_settings() {
        let db = Db::open_in_memory().unwrap();
        assert_eq!(db.setting("dir").unwrap(), None);
        db.set_setting("dir", "/a").unwrap();
        db.set_setting("dir", "/b").unwrap();
        assert_eq!(db.setting("dir").unwrap().as_deref(), Some("/b"));
    }
}
