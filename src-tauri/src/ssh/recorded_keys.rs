use std::borrow::Cow;
use std::path::Path;

use russh::keys::{known_hosts, Algorithm, Error};
use russh::Preferred;

/// The types of the keys recorded for a server: `None` when it was never seen, empty when it was
/// but its entries cannot be read.
pub fn algorithms(known_hosts: &Path, host: &str, port: u16) -> Option<Vec<String>> {
    let mut names: Vec<String> = Vec::new();
    match known_hosts::known_host_keys_path(host, port, known_hosts) {
        Ok(recorded) if recorded.is_empty() => return None,
        Ok(recorded) => {
            for (_, key) in recorded {
                let name = key.algorithm().as_str().to_string();
                if !names.contains(&name) {
                    names.push(name);
                }
            }
        }
        // The file itself could not be read: nothing says that this server is in it.
        Err(Error::IO(_)) => return None,
        Err(_) => {}
    }
    Some(names)
}

/// Asks a server first for the type of key it is known by, as OpenSSH does. Without this, one
/// recorded with an ECDSA key that also has an Ed25519 key would look like another server.
pub fn preferred(known_hosts: &Path, host: &str, port: u16) -> Preferred {
    let recorded: Vec<Algorithm> = known_hosts::known_host_keys_path(host, port, known_hosts)
        .unwrap_or_default()
        .into_iter()
        .map(|(_, key)| key.algorithm())
        .collect();
    let (mut order, others): (Vec<Algorithm>, Vec<Algorithm>) = Preferred::DEFAULT
        .key
        .iter()
        .cloned()
        .partition(|offered| recorded.iter().any(|known| is_same_type(offered, known)));
    order.extend(others);
    Preferred {
        key: Cow::Owned(order),
        ..Preferred::DEFAULT
    }
}

/// An RSA key is one type, whichever hash signs with it.
fn is_same_type(a: &Algorithm, b: &Algorithm) -> bool {
    a == b || matches!((a, b), (Algorithm::Rsa { .. }, Algorithm::Rsa { .. }))
}

#[cfg(test)]
mod tests {
    use russh::keys::Algorithm;
    use russh::Preferred;

    use super::{algorithms, preferred};

    const ED25519: &str = "AAAAC3NzaC1lZDI1NTE5AAAAIJdD7y3aLq454yWBdwLWbieU1ebz9/cu7/QEXn9OIeZJ";
    const ECDSA: &str = "AAAAE2VjZHNhLXNoYTItbmlzdHAyNTYAAAAIbmlzdHAyNTYAAABBBHYV8+sWFoOS4eBtLnXZKSEL+ClVoMmEsF7EHRKu8QWCQcaSTyOE6J5BtuUBn+apMR9IBYoOfqfGkt7VL7KMb4A=";
    const RSA: &str = "AAAAB3NzaC1yc2EAAAADAQABAAABAQDNYldXI/Citj97/1F3Y/7YP/IuPtHZtp2kXcs0UM2aNftbOPPUJICpD4DRpgKJNQWCNkNETGQKyyYr83CnIP7nBwErfIQiLjZlhGiNIQM1lgetsETvWlPmqS68vVUPtlVt4oLTD0LS/6zP14lgZNn2JECrNYi7ds23av6h5cS+KCjNQ6/kVNRphRZJAtB0Yo6zYkF+snALIS7ewfsF8f5goh/DHsBcQMk5LS6FrBqf/I4Q55bwUSuNKEJZJzlH3nK6pRx1CWnioXtiD24Pepg76bdYKCz3PGwBnN4tlFryLTsoBDSbPegwOjYjiPfNLeyZkSti0mXHwloVxecXgh0Z";

    fn with_file<T>(content: &str, check: impl Fn(&std::path::Path) -> T) -> T {
        let dir = tempfile::tempdir().expect("dossier temporaire");
        let path = dir.path().join("known_hosts");
        std::fs::write(&path, content).expect("écriture known_hosts");
        check(&path)
    }

    #[test]
    fn tells_a_new_server_from_a_known_one() {
        let content = format!(
            "a.example.com ecdsa-sha2-nistp256 {ECDSA}\nb.example.com ssh-ed25519 {ED25519}\nb.example.com ssh-rsa {RSA}\nc.example.com ssh-new illisible\n"
        );
        with_file(&content, |path| {
            let of = |host| algorithms(path, host, 22);
            assert_eq!(
                of("a.example.com"),
                Some(vec!["ecdsa-sha2-nistp256".into()])
            );
            assert_eq!(
                of("b.example.com"),
                Some(vec!["ssh-ed25519".into(), "ssh-rsa".into()])
            );
            assert_eq!(of("c.example.com"), Some(vec![]));
            assert_eq!(of("d.example.com"), None);
            assert_eq!(algorithms(path, "a.example.com", 2222), None);
            assert_eq!(algorithms(&path.join("absent"), "a.example.com", 22), None);
        });
    }

    #[test]
    fn asks_first_for_the_known_type_and_still_offers_the_others() {
        let content = format!("a.example.com ssh-rsa {RSA}\n");
        with_file(&content, |path| {
            let order = preferred(path, "a.example.com", 22).key;
            assert!(matches!(order[0], Algorithm::Rsa { .. }));
            assert_eq!(order.len(), Preferred::DEFAULT.key.len());
            assert_eq!(
                preferred(path, "b.example.com", 22).key,
                Preferred::DEFAULT.key
            );
        });
    }
}
