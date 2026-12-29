<div align="center">

# SSHelf

**Your SSH servers, neatly shelved. One click and you're in.**

A lightweight, modern desktop SSH client: your connections saved, opened in a single click,
all gathered as tabs in one window.

[![Release](https://github.com/tguillain/SSHelf/actions/workflows/release.yml/badge.svg)](https://github.com/tguillain/SSHelf/actions/workflows/release.yml)
[![Latest version](https://img.shields.io/github/v/release/tguillain/SSHelf?label=version)](https://github.com/tguillain/SSHelf/releases/latest)
![Platforms](https://img.shields.io/badge/platforms-Windows%20%7C%20macOS%20%7C%20Linux-informational)
![Rust](https://img.shields.io/badge/SSH%20core-Rust-dea584?logo=rust)
![Tauri](https://img.shields.io/badge/Tauri-2-24c8db?logo=tauri)

[**Download**](https://github.com/tguillain/SSHelf/releases/latest) ·
[Features](#features) ·
[Roadmap](#roadmap) ·
[Contributing](#contributing)

</div>

---

## Why SSHelf?

Typing `ssh deploy@web-prod-02 -p 2222` for the hundredth time, juggling ten terminal windows,
double-checking you're really on staging before running that command…
SSHelf puts all of that on a shelf.

- **Genuinely lightweight**: an installer of **about 3 MB** and around **30 MB of memory** at startup.
  No Electron, no bundled 150 MB browser: SSHelf uses the operating system's own WebView.
- **An SSH engine written in Rust**: connections go through [russh](https://github.com/Eugeny/russh),
  a native SSH implementation, with no dependency on OpenSSH or PuTTY.
- **Built for people who manage dozens of servers**: everything is grouped by environment,
  and production stands out at a glance.

## Features

### Your connections, one click away
- Saved connections **grouped by environment**: production, staging, personal.
- **Command palette** (<kbd>⌘</kbd>+<kbd>K</kbd> on macOS, <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>K</kbd> elsewhere):
  type a few letters to connect to a server, switch tabs, start tunnels, send a snippet, open the
  Files panel or the settings, without touching the mouse.
- **Import from `~/.ssh/config`**: bring your existing hosts in with one click, `ProxyJump` included.
  `LocalForward`, `RemoteForward` and `DynamicForward` lines become SSHelf tunnels.
- **Jump hosts**: reach servers behind a bastion. Pick any saved server under *Connect through*;
  chains of several hops work too, and terminals, tunnels and files all follow the same route.
- **Edit or duplicate** a saved connection: perfect for `web-01`, `web-02`, `web-03`…
- **Back up or move your servers**: *Settings → Backup and transfer* exports your servers, tunnels and
  snippets to one file, and imports it on another computer. Passwords never go in the file, and an
  import only adds what's missing, then warns about key files this computer doesn't have.
- **Username check**: a warning if a username has capital letters, since Linux usernames are
  case-sensitive and almost always lowercase.

### Many sessions, one window
- Each connection opens in its own **tab**; middle-click to close it.
- **Several sessions on the same server**: <kbd>⌘</kbd>/<kbd>Ctrl</kbd>+click a server (or **New session** in its right-click
  menu) to open another tab on it, for example to keep a `tail -f` running while you work.
- **Split view** to keep two servers side by side.
- **Broadcast**: type in several tabs at once, for example to run the same update on `web-01`,
  `web-02` and `web-03`. Turn it on with the **Broadcast** button or <kbd>⌘</kbd>+<kbd>⇧</kbd>+<kbd>B</kbd>
  (<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>B</kbd> elsewhere), then pick the tabs. Production tabs are left out
  until you add them, and each visible terminal says which tabs receive your typing.
- Connection dropped (sleep, a Wi-Fi change)? The tab **reconnects by itself**, or press <kbd>Enter</kbd>
  to reconnect right away.

### Files
- A **Files** panel next to any terminal tab, on the same connection: no second login.
- Browse folders, show hidden files, create folders, rename and delete.
- **Edit** a remote file in your usual editor: every save goes straight back to the server, and if
  the file changed on the server meanwhile, SSHelf asks before overwriting it.
- **Upload** files and whole folders with a button or by **dragging them from Finder or Explorer**;
  **download** them anywhere you choose. Progress, file counts and cancel for every transfer.
- Safe by design: a file only gets its real name once it has fully arrived, uploading into an
  existing folder asks before merging, replaced files keep their permissions, and symbolic links are
  never followed.

### Tunnels
Add tunnels in a connection's settings, then start and stop them from the server page or the server's menu.
Three types, like their `ssh` equivalents:
- **Local** (`ssh -L`): reach a database or a web admin running on a server **from `localhost` on your
  computer**, for example `5432 → localhost:5432`.
- **Remote** (`ssh -R`): let the server reach something running on your computer, for example port
  `8080` on the server → your dev server on `localhost:3000`.
- **SOCKS** (`ssh -D`): a SOCKS5 proxy on your computer (usually port `1080`). Point a browser or
  `curl --socks5-hostname` at it, and traffic goes out through the server, which also resolves the names.

Tunnels run on their own connection, so opening or closing terminal tabs doesn't affect them.
- The toolbar shows the running tunnels and copies their address.
- If the connection drops (sleep, a Wi-Fi change), tunnels **reconnect by themselves**.
- Tunnels only listen on `127.0.0.1`: local and SOCKS tunnels on your computer, remote ones on the server.

### A real terminal
- **WebGL-accelerated xterm.js** rendering: 256 colours, and `vim`, `htop` and `tmux` display properly.
- Automatic resizing, 10,000 lines of scrollback, JetBrains Mono font.
- **Search the scrollback**, **zoom** the font, **copy on select** and **paste with a right-click**.
- **Clickable links**: <kbd>Ctrl</kbd>+click a URL to open it in your browser.
- **Save the output** of a tab to a text file with <kbd>⌘</kbd>+<kbd>S</kbd> (<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd>
  elsewhere), or **record it live** until you stop, from the command palette: handy to keep the trace of
  an upgrade. Colours are removed and progress bars keep only their last state.
- **Snippets**: save the commands you type often in the settings, then send them from the command
  palette. <kbd>↵</kbd> pastes one into the active terminal so you can check it first,
  <kbd>⌘</kbd>+<kbd>↵</kbd> also runs it. Multi-line snippets paste as one block.

### Security first
- **Host key verification** against your `~/.ssh/known_hosts`: confirmation on first contact,
  connection **blocked** if the server's key changes.
- **Passwords and passphrases stored in the system keychain** (Windows Credential Manager,
  macOS Keychain, Secret Service on Linux), never in plain text on disk.
- Authentication by **password**, **private key** (encrypted or not) or **SSH agent**
  (OpenSSH, Pageant).
- **Two-factor login**: when a server asks for more, such as a code from your authenticator app,
  SSHelf shows its questions in a prompt. It also logs in to servers that only take passwords that
  way. Codes are never saved.
- **Red-tinted terminal** on production servers, and the word *Production* in the title and the tab,
  so you always know where you're typing.
- **Errors that point to the fix**: when a server refuses your key, SSHelf lists the likely causes
  (the username, the key missing from the server's `authorized_keys`, a different key expected).

### At home on every system
- On **macOS**, the window uses the native red, yellow and green buttons inside the sidebar, and
  shortcuts are shown with <kbd>⌘</kbd>.
- On **Windows** and **Linux**, the window buttons sit in the toolbar.

### Your way
- A **light theme** and a dark one. By default SSHelf follows your system, and switches when it does.
- A **settings** page: theme, language, terminal font size, copy-on-select and right-click paste.
  Open it with <kbd>⌘</kbd>+<kbd>,</kbd> (**SSHelf → Settings…** on macOS) or <kbd>Ctrl</kbd>+<kbd>,</kbd>
  and the gear in the toolbar on Windows and Linux.

### Always up to date
- SSHelf checks for new versions on startup and **updates itself in one click**.
  Updates are signed and verified before they are installed.

> [!NOTE]
> The interface is available in English and French. It follows your system language, and you
> can switch it at any time in the settings or from the command palette.

## Keyboard shortcuts

On macOS, use <kbd>⌘</kbd> wherever this table says <kbd>Ctrl</kbd>: the app shows ⌘ in its own labels.

| Shortcut | Action |
|---|---|
| <kbd>⌘</kbd>+<kbd>K</kbd> (macOS) / <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>K</kbd> | Command palette |
| <kbd>Ctrl</kbd>+<kbd>K</kbd> outside the terminal (Windows, Linux) | Search servers |
| <kbd>Ctrl</kbd>+<kbd>,</kbd> | Open the settings |
| <kbd>Ctrl</kbd>+click on a server | Open another session on it |
| <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>F</kbd> | Search the terminal scrollback |
| <kbd>Ctrl</kbd>+<kbd>=</kbd> / <kbd>Ctrl</kbd>+<kbd>-</kbd> / <kbd>Ctrl</kbd>+<kbd>0</kbd> | Zoom in / out / reset |
| <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>C</kbd> / <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd> | Copy / paste |
| Right-click in the terminal | Copy the selection, or paste when nothing is selected |
| Middle-click on a tab | Close it |
| <kbd>Enter</kbd> after a disconnection | Reconnect |

## Installation

Download the installer for your system from the
[releases page](https://github.com/tguillain/SSHelf/releases/latest).

| System | File |
|---|---|
| Windows 10 / 11 | `SSHelf_x.y.z_x64-setup.exe` (no admin rights needed) or `.msi` |
| macOS Apple Silicon | `SSHelf_x.y.z_aarch64.dmg` |
| macOS Intel | `SSHelf_x.y.z_x64.dmg` |
| Linux | `.AppImage`, `.deb` or `.rpm` |

> [!NOTE]
> Installers are not signed with a publisher certificate yet.
> **Windows** shows "Unknown publisher": click *More info*, then *Run anyway*.
> **macOS** says it "could not verify" SSHelf on first launch: click *Done*, open
> *System Settings → Privacy & Security*, scroll down and click *Open Anyway* next to SSHelf.
>
> If macOS says SSHelf **"is damaged and can't be opened"** (releases up to 0.3.0), the app is fine:
> move it to *Applications*, then run `xattr -dr com.apple.quarantine /Applications/SSHelf.app`
> in Terminal.

## Roadmap

SSHelf is just getting started. Here's what's next:

- [x] English interface
- [x] Command palette (connect, switch tabs, tunnels, files, snippets, settings)
- [x] Snippets: saved commands, sent from the palette
- [x] **File browser** (SFTP): browse, manage, upload and download files and folders
- [x] **Tunnels**: local, remote and SOCKS
- [x] Automatic tunnel reconnection
- [x] Light theme and a settings page
- [x] Automatic updates
- [x] Native macOS window buttons and <kbd>⌘</kbd> shortcuts
- [ ] Notarized macOS app and signed Windows installers (no first-launch warning)
- [x] Jump hosts (ProxyJump)
- [x] Two-factor login (keyboard-interactive)
- [x] Broadcast typing to several tabs
- [x] Export and import servers, tunnels and snippets
- [x] Save or record a session's output

Got an idea or a need? [Open an issue](https://github.com/tguillain/SSHelf/issues):
now is the best time to shape where the project goes.

## Development

**Prerequisites**: [Node.js](https://nodejs.org) 22+, stable [Rust](https://rustup.rs), and the
[Tauri system dependencies](https://tauri.app/start/prerequisites/) for your OS.

```bash
git clone https://github.com/tguillain/SSHelf.git
cd SSHelf
npm install
npm run tauri dev
```

| Command | What it does |
|---|---|
| `npm run tauri dev` | Runs the app with hot reload |
| `npm run tauri build` | Builds the installers into `src-tauri/target/release/bundle/` |
| `cargo test` (in `src-tauri/`) | Rust tests, including a real in-memory SSH server |
| `npm test` | Interface tests (Vitest) |
| `cargo clippy --all-targets -- -D warnings` and `cargo fmt --check` (in `src-tauri/`) | Rust lint and formatting checks, as run on every pull request |

### Under the hood

| Layer | Technology |
|---|---|
| App shell | [Tauri 2](https://tauri.app) |
| SSH engine | [russh](https://github.com/Eugeny/russh) (Rust, *ring* cryptography) |
| Secrets | [keyring](https://crates.io/crates/keyring) |
| Interface | React 19, TypeScript, Vite |
| Terminal | [xterm.js](https://xtermjs.org) with WebGL rendering |

### Releasing a version

1. Bump the version in `package.json`, `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml`,
   plus the matching lines in `package-lock.json` and `src-tauri/Cargo.lock`.
2. Push a tag: `git tag -a vX.Y.Z -m "SSHelf X.Y.Z" && git push origin main vX.Y.Z`.
3. GitHub Actions runs the tests, creates a single draft release, builds the installers for all
   three platforms into it, then checks the release is complete (one release for the tag, and an
   update entry with its file for every platform). Once that check passes, publish the draft from
   the *Releases* tab.

The release notes are written automatically from the pull requests merged since the previous tag,
so give pull requests titles that make sense to users.

Update packages are signed: the repository needs a `TAURI_SIGNING_PRIVATE_KEY` secret holding the
private key whose public half is in `src-tauri/tauri.conf.json`. Local builds don't need it.

## Contributing

Feedback of any size is welcome: a bug, a daily annoyance, a feature idea.
Open an [issue](https://github.com/tguillain/SSHelf/issues) or send a pull request directly.

If SSHelf saves you time, a ⭐ on the repo helps the project get noticed.
