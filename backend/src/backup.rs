//! `vault-server --backup` and `--restore`: one-file copies of the database,
//! safe while the server runs. A plain copy of the database file is not: the
//! newest saves are in the `-wal` file beside it.

use std::ffi::OsString;
use std::fs::{File, OpenOptions};
use std::io::{self, IsTerminal, Read, Seek, Write};
use std::path::{Path, PathBuf};
use std::time::Duration;

use rusqlite::backup::{Backup, StepResult};
use rusqlite::{Connection, OpenFlags, OptionalExtension, params};
use sha2::{Digest, Sha256};

use crate::db::{explain, keep_wal_files};

/// Stands for standard output or standard input in place of a file name.
const STDIO: &str = "-";

/// How far a restore moves the version on. Pages that are open know the vault by its
/// version, so a restored vault must not come back with one that a page has seen: the
/// page would save over it. The gap is for the saves that nobody can count any more,
/// because the database they were in is gone.
const VERSION_GAP: i64 = 1000;

/// Ends a backup, with the SHA-256 of all bytes before it. SQLite finds a damaged page, but not
/// a damaged vault inside one, and the server cannot read the vault to tell. SQLite passes
/// over what follows its last page, so older servers and tools can read the file as well.
const SEAL: &[u8; 16] = b"\nvault-sha256:v1";
const SEAL_LEN: usize = SEAL.len() + 32;

/// What a backup holds, in words for the person who runs the command.
type Summary = String;

/// Writes the vault in `db_path` to the new file `target`, or to standard output for `-`.
pub fn backup(db_path: &Path, target: &Path) -> Result<Summary, String> {
    let conn = open_live(db_path)?;
    if target != Path::new(STDIO) {
        let mut file = NewFile::create(target.to_path_buf())?;
        let summary = write_copy(&conn, &mut file)?;
        file.keep = true;
        return Ok(summary);
    }

    let mut out = io::stdout().lock();
    if out.is_terminal() {
        return Err("the backup would go to the screen; send it to a file with '>'".to_string());
    }
    // SQLite needs a real file, and beside the database is the only place sure to have room.
    let mut file = NewFile::create(working_file(db_path))?;
    let summary = write_copy(&conn, &mut file)?;
    io::copy(&mut file.handle, &mut out)
        .and_then(|_| out.flush())
        .map_err(|e| format!("could not write the backup: {e}"))?;
    Ok(summary)
}

/// Replaces the vault in `db_path` with the backup `source` (standard input for `-`).
/// Nothing is changed unless the whole backup was read and found good.
pub fn restore(db_path: &Path, source: &Path) -> Result<Summary, String> {
    let damaged = |e: String| {
        format!("{e}. If the present database is damaged, see 'Backup and Restore' in the README")
    };
    let mut live = open_live(db_path).map_err(damaged)?;

    let mut input: Box<dyn Read> = if source == Path::new(STDIO) {
        if io::stdin().is_terminal() {
            return Err("no backup given; send it in with '<'".to_string());
        }
        Box::new(io::stdin().lock())
    } else {
        Box::new(
            File::open(source).map_err(|e| format!("could not open {}: {e}", source.display()))?,
        )
    };
    let mut staged = NewFile::create(working_file(db_path))?;
    io::copy(&mut input, &mut staged.handle)
        .map_err(|e| format!("could not read the backup: {e}"))?;
    let sealed = unseal(&mut staged.handle)?;

    let copy = open_existing(&staged.path).map_err(|_| {
        "this is not a backup of the Vault server (a file exported in Settings is imported there)"
    })?;
    let summary = check(&copy)?;
    let version = move_version_on(&copy, &live).map_err(damaged)?;
    copy_over(&copy, &mut live).map_err(|e| {
        damaged(format!(
            "could not replace the vault in {}: {e}",
            db_path.display()
        ))
    })?;
    // The replaced vault should not stay in the WAL file. The restore is done either way.
    let _ = live.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);");
    let unchecked = if sealed {
        ""
    } else {
        ". This backup has no checksum (older Vaults wrote none), so damage inside the vault \
         could not be ruled out: unlock it to make sure"
    };
    Ok(format!(
        "{summary}. Its version is now {version}, so that open pages notice the restore{unchecked}"
    ))
}

/// Opens a database that must be there already: a wrong path must not make an empty one.
fn open_existing(path: &Path) -> Result<Connection, String> {
    let open = || {
        let conn = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_WRITE)?;
        conn.busy_timeout(Duration::from_secs(10))?;
        conn.execute_batch("PRAGMA synchronous = FULL; PRAGMA secure_delete = ON;")?;
        Ok::<_, rusqlite::Error>(conn)
    };
    open().map_err(|e| {
        format!(
            "could not open the database {}: {}",
            path.display(),
            explain(&e)
        )
    })
}

/// Opens the server's own database. When the server is stopped, this is the last to close it,
/// so it leaves the WAL file there as the server does, and empties it as the server would.
fn open_live(path: &Path) -> Result<Connection, String> {
    let conn = open_existing(path)?;
    keep_wal_files(&conn)
        .and_then(|()| conn.execute_batch("PRAGMA journal_size_limit = 0;"))
        .map_err(|e| format!("could not open the database {}: {e}", path.display()))?;
    Ok(conn)
}

fn write_copy(conn: &Connection, file: &mut NewFile) -> Result<Summary, String> {
    let name = file
        .path
        .to_str()
        .ok_or("the file name must be valid UTF-8")?;
    conn.execute("VACUUM INTO ?1", params![name])
        .map_err(|e| format!("could not write the backup: {}", explain(&e)))?;
    let summary = check(&open_existing(&file.path)?)?;
    seal(&mut file.handle).map_err(|e| format!("could not write the backup: {e}"))?;
    Ok(summary)
}

fn seal(file: &mut File) -> io::Result<()> {
    file.rewind()?;
    let mut hasher = Sha256::new();
    io::copy(file, &mut hasher)?;
    file.write_all(SEAL)?;
    file.write_all(&hasher.finalize())?;
    file.sync_all()?;
    file.rewind()
}

/// How long the database in `file` says it is: its number of pages times their size.
fn database_len(file: &mut File) -> io::Result<u64> {
    let mut header = [0; 32];
    file.rewind()?;
    file.read_exact(&mut header)?;
    let page = match u16::from_be_bytes([header[16], header[17]]) {
        1 => 65536,
        size => u64::from(size),
    };
    let pages = u32::from_be_bytes([header[28], header[29], header[30], header[31]]);
    Ok(page * u64::from(pages))
}

/// Compares a backup with its seal and takes the seal off. False if it never had one: then
/// nothing follows the database. A seal that was cut or written over is damage.
fn unseal(file: &mut File) -> Result<bool, String> {
    let mut read = || {
        let len = file.metadata()?.len();
        let Some(body) = len.checked_sub(SEAL_LEN as u64) else {
            return Ok(None);
        };
        file.rewind()?;
        let mut hasher = Sha256::new();
        io::copy(&mut (&mut *file).take(body), &mut hasher)?;
        let mut seal = [0; SEAL_LEN];
        file.read_exact(&mut seal)?;
        let (mark, sum) = seal.split_at(SEAL.len());
        if mark != SEAL {
            let more = file.rewind().and_then(|()| {
                let mut magic = [0; 16];
                file.read_exact(&mut magic)?;
                Ok(&magic == b"SQLite format 3\0" && len > database_len(file)?)
            })?;
            return Ok(more.then_some(false));
        }
        file.set_len(body)?;
        Ok::<_, io::Error>(Some(sum == hasher.finalize().as_slice()))
    };
    match read().map_err(|e| format!("could not read the backup: {e}"))? {
        Some(false) => Err(
            "this backup is damaged: it is not as it was written. Nothing was changed; use another backup"
                .to_string(),
        ),
        sealed => Ok(sealed.is_some()),
    }
}

/// Makes sure that a database is whole and holds a vault, and says which one.
fn check(conn: &Connection) -> Result<Summary, String> {
    let read = || {
        let state: String = conn.query_row("PRAGMA integrity_check(1)", [], |r| r.get(0))?;
        // The tables the server needs. Naming the columns makes a foreign database fail here.
        conn.prepare("SELECT seed, expires_at FROM pending_challenges")?;
        conn.prepare("SELECT id, consecutive_failures, locked_until FROM gate_rate_limit")?;
        let snapshots: i64 = conn.query_row(
            "SELECT COUNT(id) FROM (SELECT id, version, encrypted_blob, blob_bytes, created_at FROM vault_revisions)",
            [],
            |r| r.get(0),
        )?;
        let vault: Option<(i64, String)> = conn
            .query_row(
                "SELECT version, updated_at, kdf_salt, kdf_params_json, gate_seed, gate_proof_hash,
                        encrypted_blob, blob_bytes, created_at
                 FROM vault_state WHERE id = 1",
                [],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        Ok::<_, rusqlite::Error>((state, snapshots, vault))
    };
    let (state, snapshots, vault) =
        read().map_err(|e| format!("this is not a whole Vault database: {}", explain(&e)))?;
    if state != "ok" {
        return Err(format!("the database is damaged: {state}"));
    }
    let (version, saved) = vault.ok_or("there is no vault in this database")?;
    Ok(format!(
        "vault version {version}, saved {saved}, snapshots: {snapshots}"
    ))
}

/// Gives the vault in `copy` a version above its own and above the one in `live`.
fn move_version_on(copy: &Connection, live: &Connection) -> Result<i64, String> {
    let read = "SELECT version FROM vault_state WHERE id = 1";
    let replaced: Option<i64> = live
        .query_row(read, [], |r| r.get(0))
        .optional()
        .map_err(|e| format!("could not read the present vault: {}", explain(&e)))?;
    copy.query_row(
        "UPDATE vault_state SET version = MAX(version, ?1) + ?2 WHERE id = 1 RETURNING version",
        params![replaced.unwrap_or(0), VERSION_GAP],
        |r| r.get(0),
    )
    .map_err(|e| format!("could not prepare the backup: {}", explain(&e)))
}

/// Replaces everything in `to` in one transaction. A running server sees the new vault at once.
fn copy_over(from: &Connection, to: &mut Connection) -> Result<(), String> {
    let copy = Backup::new(from, to).map_err(|e| explain(&e))?;
    match copy.step(-1).map_err(|e| explain(&e))? {
        StepResult::Done => Ok(()),
        _ => Err("the database is busy; try again".to_string()),
    }
}

/// Marks the working files of a backup or restore, which lie beside the database.
const WORKING_FILE: &str = ".copying-";

fn working_file(db_path: &Path) -> PathBuf {
    with_suffix(
        db_path,
        &format!("{WORKING_FILE}{:016x}", rand::random::<u64>()),
    )
}

/// Removes what a backup or restore left behind when it was killed: whole copies of the vault.
pub fn remove_leftovers(db_path: &Path) {
    let (Some(dir), Some(name)) = (db_path.parent(), db_path.file_name()) else {
        return;
    };
    let dir = if dir.as_os_str().is_empty() {
        Path::new(".")
    } else {
        dir
    };
    let prefix = format!("{}{WORKING_FILE}", name.to_string_lossy());
    for entry in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        if entry.file_name().to_string_lossy().starts_with(&prefix) {
            let _ = std::fs::remove_file(entry.path());
        }
    }
}

fn with_suffix(path: &Path, suffix: &str) -> PathBuf {
    let mut name = OsString::from(path);
    name.push(suffix);
    PathBuf::from(name)
}

/// A file made by this command, readable by its owner only, and removed again unless kept.
struct NewFile {
    path: PathBuf,
    handle: File,
    keep: bool,
}

impl NewFile {
    fn create(path: PathBuf) -> Result<Self, String> {
        let mut options = OpenOptions::new();
        options.read(true).write(true).create_new(true);
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
        let handle = options
            .open(&path)
            .map_err(|e| format!("could not create {}: {e}", path.display()))?;
        Ok(Self {
            path,
            handle,
            keep: false,
        })
    }
}

impl Drop for NewFile {
    fn drop(&mut self) {
        if !self.keep {
            for suffix in ["", "-wal", "-shm", "-journal"] {
                let _ = std::fs::remove_file(with_suffix(&self.path, suffix));
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::VaultDb;
    use crate::db::tests::{blob, create_vault, open, pieces_on_disk, proof, wal_len};
    use crate::error::ApiError;

    #[cfg(unix)]
    #[test]
    fn a_backup_of_a_running_vault_holds_the_newest_save_and_restores_it() {
        use std::os::unix::fs::PermissionsExt;

        let (db, path, dir) = open(3);
        create_vault(&db);
        db.update_blob(&proof(1), 1, &blob(2)).unwrap();
        let file = dir.path().join("backup.db");
        backup(&path, &file).unwrap();
        assert_eq!(file.metadata().unwrap().permissions().mode() & 0o777, 0o600);

        // A second backup never replaces the first.
        db.update_blob(&proof(1), 2, &blob(3)).unwrap();
        let first = std::fs::read(&file).unwrap();
        assert!(backup(&path, &file).is_err());
        assert_eq!(std::fs::read(&file).unwrap(), first);

        // The running server serves the restored vault, and so does the next one.
        assert!(pieces_on_disk(&path, &blob(3)) > 200);
        restore(&path, &file).unwrap();
        assert_eq!(pieces_on_disk(&path, &blob(3)), 0);
        let after_restart = VaultDb::open(&path, 1024 * 1024, 3, 600, true).unwrap();
        for db in [&db, &after_restart] {
            let vault = db.unlock(&proof(1)).unwrap();
            assert_eq!(vault.encrypted_blob, blob(2));
            assert_eq!(vault.revisions.len(), 1);
        }
    }

    #[test]
    fn a_backup_of_a_stopped_server_leaves_the_wal_files_and_empties_them() {
        let (db, path, dir) = open(3);
        create_vault(&db);
        drop(db);
        assert!(wal_len(&path) > 0);
        backup(&path, &dir.path().join("backup.db")).unwrap();
        assert_eq!(wal_len(&path), 0);
    }

    #[test]
    fn only_the_working_files_of_a_killed_backup_or_restore_are_removed() {
        let dir = tempfile::TempDir::new().unwrap();
        let path = dir.path().join("vault.db");
        let left = working_file(&path);
        let others = [
            "vault.db",
            "vault.db-wal",
            "vault-2026.db",
            "other.db.copying-1",
        ];
        for name in others {
            std::fs::write(dir.path().join(name), "x").unwrap();
        }
        for suffix in ["", "-wal"] {
            std::fs::write(with_suffix(&left, suffix), "x").unwrap();
        }
        remove_leftovers(&path);
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), others.len());
        assert!(!left.exists());
    }

    #[test]
    fn a_page_from_before_a_restore_cannot_save_over_the_restored_vault() {
        let (db, path, dir) = open(3);
        create_vault(&db);
        let file = dir.path().join("backup.db");
        backup(&path, &file).unwrap();
        // The open page saves once more: it knows version 2.
        db.update_blob(&proof(1), 1, &blob(2)).unwrap();

        // Into the same database, and into a new one after the old one was lost.
        let (new_db, new_path, _dir) = open(3);
        for (db, path) in [(&db, &path), (&new_db, &new_path)] {
            let summary = restore(path, &file).unwrap();
            assert!(summary.starts_with("vault version 1, saved "), "{summary}");
            let restored = db.unlock(&proof(1)).unwrap().version;
            assert!(summary.contains(&format!("now {restored},")), "{summary}");
            for saves in 0..3 {
                assert!(matches!(
                    db.update_blob(&proof(1), 2, &blob(9)),
                    Err(ApiError::Conflict(_))
                ));
                db.update_blob(&proof(1), restored + saves, &blob(3))
                    .unwrap();
            }
            // The same backup again: another version than the first time.
            restore(path, &file).unwrap();
            assert!(db.unlock(&proof(1)).unwrap().version > restored + 3);
        }
    }

    /// The backup `file` with one other letter in the first place that holds `text`.
    fn damaged(file: &[u8], text: &str) -> Vec<u8> {
        let mut file = file.to_vec();
        let at = file.windows(40).position(|w| w == &text.as_bytes()[..40]);
        file[at.unwrap() + 20] ^= 1;
        file
    }

    #[test]
    fn a_backup_without_a_checksum_is_restored_and_says_that_it_was_not_checked() {
        let (db, path, dir) = open(3);
        create_vault(&db);
        let seed = db.issue_challenge().unwrap().gate_seed;
        let file = dir.path().join("backup.db");
        backup(&path, &file).unwrap();
        assert!(!restore(&path, &file).unwrap().contains("no checksum"));

        let sealed = std::fs::read(&file).unwrap();
        let old = &sealed[..sealed.len() - SEAL_LEN];
        std::fs::write(&file, old).unwrap();
        assert!(restore(&path, &file).unwrap().contains("no checksum"));
        assert_eq!(db.unlock(&proof(1)).unwrap().encrypted_blob, blob(1));

        // What SQLite itself can tell still counts: here a row that differs from its index.
        std::fs::write(&file, damaged(old, &seed)).unwrap();
        assert!(restore(&path, &file).is_err());
    }

    #[test]
    fn a_bad_backup_changes_nothing_and_a_wrong_path_makes_no_database() {
        let (db, path, dir) = open(3);
        create_vault(&db);
        let good = dir.path().join("good.db");
        backup(&path, &good).unwrap();
        let good = std::fs::read(&good).unwrap();

        let (_empty, no_vault, _dir) = open(3);
        let bad = dir.path().join("bad.db");
        for bytes in [
            Vec::new(),
            b"{\"format\":\"noblephox-vault-backup-v1\"}".to_vec(),
            good[..good.len() / 2].to_vec(),
            std::fs::read(&no_vault).unwrap(),
            // SQLite finds nothing wrong with these: the damage is inside the vault, or after
            // the last page.
            damaged(&good, &blob(1)),
            good[..good.len() - 1].to_vec(),
            good[..good.len() - SEAL_LEN + 1].to_vec(),
            [&good[..], b"Backup written"].concat(),
        ] {
            std::fs::write(&bad, bytes).unwrap();
            assert!(restore(&path, &bad).is_err());
            assert_eq!(db.unlock(&proof(1)).unwrap().encrypted_blob, blob(1));
        }

        let nowhere = dir.path().join("nowhere.db");
        assert!(backup(&nowhere, &dir.path().join("copy.db")).is_err());
        assert!(!nowhere.exists());
    }
}
