use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::Path;

fn write(path: &Path, contents: &str) -> Result<(), String> {
    let temporary = path.with_extension("txt.tmp");
    fs::write(&temporary, contents).map_err(|error| error.to_string())?;
    fs::rename(&temporary, path).map_err(|error| {
        let _ = fs::remove_file(&temporary);
        error.to_string()
    })
}

fn append(path: &Path, contents: &str) -> Result<(), String> {
    let mut file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)
        .map_err(|error| error.to_string())?;
    file.write_all(contents.as_bytes())
        .map_err(|error| error.to_string())
}

/// Writes a whole saved output in one go.
#[tauri::command]
pub fn write_output(path: String, contents: String) -> Result<(), String> {
    write(Path::new(&path), &contents)
}

/// Adds the next lines of a recording; the file is created on the first call.
#[tauri::command]
pub fn append_output(path: String, contents: String) -> Result<(), String> {
    append(Path::new(&path), &contents)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_a_saved_output_without_leftovers() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("web-01.txt");
        write(&path, "first\n").unwrap();
        write(&path, "second\n").unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "second\n");
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
    }

    #[test]
    fn appends_a_recording_piece_by_piece() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("recording.txt");
        append(&path, "# header\n\n").unwrap();
        append(&path, "line 1\nline 2\n").unwrap();
        assert_eq!(
            fs::read_to_string(&path).unwrap(),
            "# header\n\nline 1\nline 2\n"
        );
    }
}
