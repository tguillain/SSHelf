use std::path::Path;

use russh::keys::{known_hosts, parse_public_key_base64};

/// The line of the file, comments included, that holds the entry russh reports as `counted`.
///
/// russh numbers the entries without counting the comment lines. This only serves what is shown
/// to the user, and only reads: `None` whenever the entry cannot be found for certain.
pub fn file_line(known_hosts: &Path, host: &str, port: u16, counted: usize) -> Option<usize> {
    let (_, recorded) = known_hosts::known_host_keys_path(host, port, known_hosts)
        .ok()?
        .into_iter()
        .find(|(line, _)| *line == counted)?;
    let content = std::fs::read_to_string(known_hosts).ok()?;
    let (index, entry) = content
        .split_inclusive('\n')
        .enumerate()
        .filter(|(_, line)| !line.starts_with('#'))
        .nth(counted.checked_sub(1)?)?;
    let key = entry.split(' ').nth(2)?;
    (parse_public_key_base64(key).ok()? == recorded).then_some(index + 1)
}

#[cfg(test)]
mod tests {
    use russh::keys::known_hosts;

    use super::file_line;

    const RECORDED: &str = "AAAAC3NzaC1lZDI1NTE5AAAAIJdD7y3aLq454yWBdwLWbieU1ebz9/cu7/QEXn9OIeZJ";
    const OTHER: &str = "AAAAC3NzaC1lZDI1NTE5AAAAILIG2T/B0l0gaqj3puu510tu9N1OkQ4znY3LYuEm5zCF";

    fn line_of(content: &str, host: &str, port: u16) -> Option<usize> {
        let dir = tempfile::tempdir().expect("dossier temporaire");
        let path = dir.path().join("known_hosts");
        std::fs::write(&path, content).expect("écriture known_hosts");
        let (counted, _) = known_hosts::known_host_keys_path(host, port, &path)
            .expect("known_hosts lisible")
            .pop()?;
        file_line(&path, host, port, counted)
    }

    #[test]
    fn counts_comments_and_blank_lines() {
        let content = format!(
            "# serveurs\n\nother.example.com ssh-ed25519 {OTHER}\n# git\n#\n\ngit.example.com ssh-ed25519 {RECORDED}\n"
        );
        assert_eq!(line_of(&content, "git.example.com", 22), Some(7));
    }

    #[test]
    fn handles_windows_line_ends_a_port_and_no_final_newline() {
        let content =
            format!("# a\r\n[git.example.com]:2222 ssh-ed25519 {RECORDED} commentaire\r\n");
        assert_eq!(line_of(&content, "git.example.com", 2222), Some(2));
        let content = format!("#\ngit.example.com ssh-ed25519 {RECORDED}");
        assert_eq!(line_of(&content, "git.example.com", 22), Some(2));
    }

    #[test]
    fn says_nothing_when_the_entry_is_not_there() {
        let dir = tempfile::tempdir().expect("dossier temporaire");
        let path = dir.path().join("known_hosts");
        assert_eq!(file_line(&path, "git.example.com", 22, 1), None);
        std::fs::write(&path, format!("other.example.com ssh-ed25519 {OTHER}\n"))
            .expect("écriture known_hosts");
        assert_eq!(file_line(&path, "git.example.com", 22, 1), None);
        assert_eq!(file_line(&path, "other.example.com", 22, 4), None);
    }
}
