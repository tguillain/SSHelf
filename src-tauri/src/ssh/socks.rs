use std::net::{Ipv4Addr, Ipv6Addr};

use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};

const VERSION: u8 = 5;
const NO_AUTHENTICATION: u8 = 0x00;
const NO_ACCEPTABLE_METHOD: u8 = 0xff;
const CONNECT: u8 = 0x01;
const ADDRESS_IPV4: u8 = 0x01;
const ADDRESS_DOMAIN: u8 = 0x03;
const ADDRESS_IPV6: u8 = 0x04;

pub const REPLY_SUCCEEDED: u8 = 0x00;
pub const REPLY_HOST_UNREACHABLE: u8 = 0x04;
const REPLY_COMMAND_NOT_SUPPORTED: u8 = 0x07;
const REPLY_ADDRESS_NOT_SUPPORTED: u8 = 0x08;

#[derive(Debug, PartialEq, Eq)]
pub struct Target {
    pub host: String,
    pub port: u16,
}

#[derive(Debug, PartialEq, Eq)]
pub enum HandshakeError {
    Io,
    NotSocks5,
    NoAcceptableMethod,
    UnsupportedCommand,
    UnsupportedAddress,
}

impl From<std::io::Error> for HandshakeError {
    fn from(_: std::io::Error) -> Self {
        Self::Io
    }
}

pub async fn reply<S: AsyncWrite + Unpin>(stream: &mut S, code: u8) -> std::io::Result<()> {
    stream
        .write_all(&[VERSION, code, 0, ADDRESS_IPV4, 0, 0, 0, 0, 0, 0])
        .await
}

async fn read_target<S: AsyncRead + Unpin>(
    stream: &mut S,
    kind: u8,
) -> Result<String, HandshakeError> {
    match kind {
        ADDRESS_IPV4 => {
            let mut octets = [0; 4];
            stream.read_exact(&mut octets).await?;
            Ok(Ipv4Addr::from(octets).to_string())
        }
        ADDRESS_IPV6 => {
            let mut octets = [0; 16];
            stream.read_exact(&mut octets).await?;
            Ok(Ipv6Addr::from(octets).to_string())
        }
        ADDRESS_DOMAIN => {
            let length = stream.read_u8().await?;
            let mut name = vec![0; usize::from(length)];
            stream.read_exact(&mut name).await?;
            String::from_utf8(name).map_err(|_| HandshakeError::UnsupportedAddress)
        }
        _ => Err(HandshakeError::UnsupportedAddress),
    }
}

/// Runs the SOCKS5 greeting and request, without authentication and for CONNECT only.
/// On success, the caller must answer with [`reply`] once it knows whether the target is reachable.
pub async fn handshake<S: AsyncRead + AsyncWrite + Unpin>(
    stream: &mut S,
) -> Result<Target, HandshakeError> {
    let mut greeting = [0; 2];
    stream.read_exact(&mut greeting).await?;
    if greeting[0] != VERSION {
        return Err(HandshakeError::NotSocks5);
    }
    let mut methods = vec![0; usize::from(greeting[1])];
    stream.read_exact(&mut methods).await?;
    if !methods.contains(&NO_AUTHENTICATION) {
        stream.write_all(&[VERSION, NO_ACCEPTABLE_METHOD]).await?;
        return Err(HandshakeError::NoAcceptableMethod);
    }
    stream.write_all(&[VERSION, NO_AUTHENTICATION]).await?;

    let mut request = [0; 4];
    stream.read_exact(&mut request).await?;
    if request[0] != VERSION {
        return Err(HandshakeError::NotSocks5);
    }
    let host = match read_target(stream, request[3]).await {
        Ok(host) => host,
        Err(error) => {
            if error == HandshakeError::UnsupportedAddress {
                reply(stream, REPLY_ADDRESS_NOT_SUPPORTED).await?;
            }
            return Err(error);
        }
    };
    let port = stream.read_u16().await?;
    if request[1] != CONNECT {
        reply(stream, REPLY_COMMAND_NOT_SUPPORTED).await?;
        return Err(HandshakeError::UnsupportedCommand);
    }
    Ok(Target { host, port })
}

#[cfg(test)]
mod tests {
    use super::*;

    async fn run(input: &[u8]) -> (Result<Target, HandshakeError>, Vec<u8>) {
        let (mut client, mut server) = tokio::io::duplex(1024);
        client.write_all(input).await.unwrap();
        let result = handshake(&mut server).await;
        drop(server);
        let mut written = Vec::new();
        client.read_to_end(&mut written).await.unwrap();
        (result, written)
    }

    #[tokio::test]
    async fn reads_a_domain_name_target() {
        let mut input = vec![5, 1, 0, 5, 1, 0, 3, 11];
        input.extend_from_slice(b"example.com");
        input.extend_from_slice(&443u16.to_be_bytes());
        let (result, written) = run(&input).await;
        assert_eq!(
            result,
            Ok(Target {
                host: "example.com".into(),
                port: 443
            })
        );
        assert_eq!(written, vec![5, 0]);
    }

    #[tokio::test]
    async fn reads_ipv4_and_ipv6_targets() {
        let (result, _) = run(&[5, 1, 0, 5, 1, 0, 1, 10, 0, 0, 7, 0, 80]).await;
        assert_eq!(result.unwrap().host, "10.0.0.7");
        let mut input = vec![5, 1, 0, 5, 1, 0, 4];
        input.extend_from_slice(&Ipv6Addr::LOCALHOST.octets());
        input.extend_from_slice(&[0, 22]);
        let (result, _) = run(&input).await;
        assert_eq!(
            result,
            Ok(Target {
                host: "::1".into(),
                port: 22
            })
        );
    }

    #[tokio::test]
    async fn refuses_clients_that_require_a_password() {
        let (result, written) = run(&[5, 1, 2]).await;
        assert_eq!(result, Err(HandshakeError::NoAcceptableMethod));
        assert_eq!(written, vec![5, 0xff]);
    }

    #[tokio::test]
    async fn refuses_commands_other_than_connect() {
        let (result, written) = run(&[5, 1, 0, 5, 2, 0, 1, 127, 0, 0, 1, 0, 80]).await;
        assert_eq!(result, Err(HandshakeError::UnsupportedCommand));
        assert_eq!(written[2..4], [5, REPLY_COMMAND_NOT_SUPPORTED]);
    }

    #[tokio::test]
    async fn rejects_socks4() {
        let (result, _) = run(&[4, 1, 0, 80]).await;
        assert_eq!(result, Err(HandshakeError::NotSocks5));
    }
}
