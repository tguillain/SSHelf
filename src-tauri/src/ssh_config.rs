use serde::Serialize;
use std::fs;
use std::path::PathBuf;

use crate::connections::TunnelKind;

const LOOPBACK_BINDS: [&str; 4] = ["localhost", "127.0.0.1", "::1", "[::1]"];

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ImportedForward {
    pub kind: TunnelKind,
    pub listen_port: u16,
    pub host: String,
    pub port: u16,
    pub asked_public: bool,
}

#[derive(Debug, Default, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ImportedHost {
    pub alias: String,
    pub host_name: Option<String>,
    pub user: Option<String>,
    pub port: Option<u16>,
    pub identity_file: Option<String>,
    pub proxy_jump: Option<String>,
    pub forwards: Vec<ImportedForward>,
    pub skipped_forwards: u16,
}

fn ssh_dir() -> Result<PathBuf, String> {
    std::env::var_os("USERPROFILE")
        .or_else(|| std::env::var_os("HOME"))
        .map(|home| PathBuf::from(home).join(".ssh"))
        .ok_or_else(|| "dossier utilisateur introuvable".to_string())
}

#[tauri::command]
pub fn import_ssh_config() -> Result<Vec<ImportedHost>, String> {
    let path = ssh_dir()?.join("config");
    if !path.exists() {
        return Ok(Vec::new());
    }
    let raw = fs::read_to_string(&path).map_err(|error| error.to_string())?;
    Ok(parse_ssh_config(&raw))
}

#[tauri::command]
pub fn list_private_keys() -> Result<Vec<String>, String> {
    let dir = ssh_dir()?;
    if !dir.exists() {
        return Ok(Vec::new());
    }
    let mut keys: Vec<String> = fs::read_dir(&dir)
        .map_err(|error| error.to_string())?
        .filter_map(Result::ok)
        .filter_map(|entry| entry.file_name().into_string().ok())
        .filter(|name| !name.ends_with(".pub") && dir.join(format!("{name}.pub")).exists())
        .collect();
    keys.sort();
    Ok(keys)
}

fn split_directive(line: &str) -> (&str, &str) {
    let end = line
        .find(|character: char| character.is_whitespace() || character == '=')
        .unwrap_or(line.len());
    let value = line[end..]
        .trim_start_matches(|character: char| character.is_whitespace() || character == '=')
        .trim()
        .trim_matches('"');
    (&line[..end], value)
}

/// Splits `[bind:]port`, `[v6-bind]:port` or `host:port` / `[v6]:port` / `host/port` at its last separator.
fn split_address(spec: &str) -> Option<(&str, u16)> {
    let (address, port) = match spec.rfind([':', '/']) {
        Some(index) => (&spec[..index], &spec[index + 1..]),
        None => ("", spec),
    };
    let port = port.parse().ok().filter(|port| *port > 0)?;
    Some((address.trim_start_matches('[').trim_end_matches(']'), port))
}

fn parse_listen(spec: &str) -> Option<(u16, bool)> {
    if spec.starts_with('/') {
        return None;
    }
    let (bind, port) = split_address(spec)?;
    let asked_public = spec.contains([':', '/']) && !LOOPBACK_BINDS.contains(&bind);
    Some((port, asked_public))
}

fn parse_target(spec: &str) -> Option<(String, u16)> {
    if spec.starts_with('/') || !spec.contains([':', '/']) {
        return None;
    }
    let (host, port) = split_address(spec)?;
    (!host.is_empty()).then(|| (host.to_string(), port))
}

/// Reads a `LocalForward`, `RemoteForward` or `DynamicForward` value.
/// Returns `None` for forms SSHelf can't run: Unix sockets, or a remote forward without a destination.
pub fn parse_forward(kind: TunnelKind, value: &str) -> Option<ImportedForward> {
    let parts: Vec<&str> = value.split_whitespace().collect();
    let (listen, target) = match (kind, parts.as_slice()) {
        (TunnelKind::Socks, [listen]) => (*listen, None),
        (TunnelKind::Local | TunnelKind::Remote, [listen, target]) => (*listen, Some(*target)),
        _ => return None,
    };
    let (listen_port, asked_public) = parse_listen(listen)?;
    let (host, port) = match target {
        Some(target) => parse_target(target)?,
        None => (String::new(), 0),
    };
    Some(ImportedForward {
        kind,
        listen_port,
        host,
        port,
        asked_public,
    })
}

fn is_concrete_alias(alias: &str) -> bool {
    !alias.contains(['*', '?']) && !alias.starts_with('!')
}

pub fn parse_ssh_config(raw: &str) -> Vec<ImportedHost> {
    let mut hosts = Vec::new();
    let mut current: Vec<ImportedHost> = Vec::new();

    for line in raw.lines().map(str::trim) {
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let (key, value) = split_directive(line);
        match key.to_ascii_lowercase().as_str() {
            "host" => {
                hosts.append(&mut current);
                current = value
                    .split_whitespace()
                    .filter(|alias| is_concrete_alias(alias))
                    .map(|alias| ImportedHost {
                        alias: alias.to_string(),
                        ..ImportedHost::default()
                    })
                    .collect();
            }
            "match" => hosts.append(&mut current),
            "hostname" => current
                .iter_mut()
                .for_each(|host| host.host_name = Some(value.to_string())),
            "user" => current
                .iter_mut()
                .for_each(|host| host.user = Some(value.to_string())),
            "port" => {
                let port = value.parse().ok();
                current.iter_mut().for_each(|host| host.port = port);
            }
            "identityfile" => current
                .iter_mut()
                .for_each(|host| host.identity_file = Some(value.to_string())),
            "proxyjump" => current
                .iter_mut()
                .for_each(|host| host.proxy_jump = Some(value.to_string())),
            directive @ ("localforward" | "remoteforward" | "dynamicforward") => {
                let kind = match directive {
                    "localforward" => TunnelKind::Local,
                    "remoteforward" => TunnelKind::Remote,
                    _ => TunnelKind::Socks,
                };
                let forward = parse_forward(kind, value);
                for host in &mut current {
                    match &forward {
                        Some(forward) => host.forwards.push(forward.clone()),
                        None => host.skipped_forwards = host.skipped_forwards.saturating_add(1),
                    }
                }
            }
            _ => {}
        }
    }
    hosts.append(&mut current);
    hosts
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_hosts_with_their_options() {
        let raw = "\
# commentaire
Host web-prod
    HostName 10.0.1.21
    User deploy
    Port 2222
    IdentityFile ~/.ssh/prod_rsa

Host pi
  HostName=192.168.1.42
  User pi
  ProxyJump bastion
";
        let hosts = parse_ssh_config(raw);
        assert_eq!(hosts.len(), 2);
        assert_eq!(
            hosts[0],
            ImportedHost {
                alias: "web-prod".into(),
                host_name: Some("10.0.1.21".into()),
                user: Some("deploy".into()),
                port: Some(2222),
                identity_file: Some("~/.ssh/prod_rsa".into()),
                proxy_jump: None,
                forwards: Vec::new(),
                skipped_forwards: 0,
            }
        );
        assert_eq!(hosts[1].proxy_jump.as_deref(), Some("bastion"));
        assert_eq!(hosts[1].host_name.as_deref(), Some("192.168.1.42"));
        assert_eq!(hosts[1].port, None);
    }

    #[test]
    fn skips_wildcards_and_applies_options_to_every_alias() {
        let raw = "Host *\n  User root\nHost a b\n  User admin\nMatch host c\n  User ignored\n";
        let hosts = parse_ssh_config(raw);
        let aliases: Vec<&str> = hosts.iter().map(|host| host.alias.as_str()).collect();
        assert_eq!(aliases, ["a", "b"]);
        assert!(hosts
            .iter()
            .all(|host| host.user.as_deref() == Some("admin")));
    }

    fn forward(
        kind: TunnelKind,
        listen_port: u16,
        host: &str,
        port: u16,
        asked_public: bool,
    ) -> ImportedForward {
        ImportedForward {
            kind,
            listen_port,
            host: host.into(),
            port,
            asked_public,
        }
    }

    #[test]
    fn reads_the_three_kinds_of_forward() {
        assert_eq!(
            parse_forward(TunnelKind::Local, "5432 localhost:5432"),
            Some(forward(TunnelKind::Local, 5432, "localhost", 5432, false))
        );
        assert_eq!(
            parse_forward(TunnelKind::Remote, "8080 127.0.0.1:3000"),
            Some(forward(TunnelKind::Remote, 8080, "127.0.0.1", 3000, false))
        );
        assert_eq!(
            parse_forward(TunnelKind::Socks, "1080"),
            Some(forward(TunnelKind::Socks, 1080, "", 0, false))
        );
    }

    #[test]
    fn understands_bind_addresses_ipv6_and_the_slash_form() {
        assert_eq!(
            parse_forward(TunnelKind::Local, "127.0.0.1:5432 db.internal:5432"),
            Some(forward(TunnelKind::Local, 5432, "db.internal", 5432, false))
        );
        assert_eq!(
            parse_forward(TunnelKind::Local, "[::1]:9000 [fd00::5]:80"),
            Some(forward(TunnelKind::Local, 9000, "fd00::5", 80, false))
        );
        assert_eq!(
            parse_forward(TunnelKind::Local, "9001 web/80"),
            Some(forward(TunnelKind::Local, 9001, "web", 80, false))
        );
        for public in ["0.0.0.0:5432", "*:5432", ":5432", "192.168.1.10:5432"] {
            let parsed = parse_forward(TunnelKind::Local, &format!("{public} db:5432"));
            assert!(
                parsed.is_some_and(|forward| forward.asked_public),
                "{public}"
            );
        }
        assert!(
            parse_forward(TunnelKind::Socks, "*:1080").is_some_and(|forward| forward.asked_public)
        );
    }

    #[test]
    fn refuses_what_sshelf_cannot_run() {
        assert_eq!(
            parse_forward(TunnelKind::Local, "/tmp/app.sock /var/run/app.sock"),
            None
        );
        assert_eq!(
            parse_forward(TunnelKind::Local, "5432 /var/run/postgresql/.s.PGSQL.5432"),
            None
        );
        assert_eq!(parse_forward(TunnelKind::Remote, "1080"), None);
        assert_eq!(parse_forward(TunnelKind::Local, "5432"), None);
        assert_eq!(parse_forward(TunnelKind::Local, "notaport db:5432"), None);
        assert_eq!(parse_forward(TunnelKind::Local, "0 db:5432"), None);
        assert_eq!(parse_forward(TunnelKind::Local, "5432 db"), None);
    }

    #[test]
    fn attaches_forwards_to_their_hosts_and_counts_the_skipped_ones() {
        let raw = "\
Host db
  HostName 10.0.0.9
  LocalForward 5432 localhost:5432
  LocalForward=5433 replica:5432
  LocalForward /tmp/a.sock /tmp/b.sock
Host dev
  RemoteForward 8080 localhost:3000
  DynamicForward 1080
  RemoteForward 1081
";
        let hosts = parse_ssh_config(raw);
        assert_eq!(hosts[0].forwards.len(), 2);
        assert_eq!(hosts[0].forwards[1].host, "replica");
        assert_eq!(hosts[0].skipped_forwards, 1);
        let kinds: Vec<TunnelKind> = hosts[1]
            .forwards
            .iter()
            .map(|forward| forward.kind)
            .collect();
        assert_eq!(kinds, [TunnelKind::Remote, TunnelKind::Socks]);
        assert_eq!(hosts[1].skipped_forwards, 1);
    }
}
