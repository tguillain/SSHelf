use std::fs;
use std::path::Path;

const MAX_BACKUP_BYTES: u64 = 5 * 1024 * 1024;

fn write(path: &Path, contents: &str) -> Result<(), String> {
    let temporary = path.with_extension("json.tmp");
    fs::write(&temporary, contents).map_err(|error| error.to_string())?;
    fs::rename(&temporary, path).map_err(|error| {
        let _ = fs::remove_file(&temporary);
        error.to_string()
    })
}

fn read(path: &Path) -> Result<String, String> {
    let size = fs::metadata(path).map_err(|error| error.to_string())?.len();
    if size > MAX_BACKUP_BYTES {
        return Err(format!(
            "the file is too large to be an SSHelf backup ({size} bytes)"
        ));
    }
    fs::read_to_string(path).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn write_backup(path: String, contents: String) -> Result<(), String> {
    write(Path::new(&path), &contents)
}

#[tauri::command]
pub fn read_backup(path: String) -> Result<String, String> {
    read(Path::new(&path))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_then_reads_back_without_leftovers() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("SSHelf backup.json");
        write(&path, "{\"format\":\"sshelf-backup\"}").unwrap();
        assert_eq!(read(&path).unwrap(), "{\"format\":\"sshelf-backup\"}");
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
    }

    #[test]
    fn refuses_files_too_large_to_be_a_backup() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("huge.json");
        let file = fs::File::create(&path).unwrap();
        file.set_len(MAX_BACKUP_BYTES + 1).unwrap();
        assert!(read(&path).unwrap_err().contains("too large"));
    }
}
