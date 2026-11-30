import { useI18n } from '../i18n/useI18n';
import { Icon } from '../ui/Icon';

export type TunnelDraft = {
  id: string;
  localPort: string;
  remoteHost: string;
  remotePort: string;
};

const MAX_PORT = 65535;
const DEFAULT_REMOTE_HOST = 'localhost';

export const parsePort = (value: string) => {
  const port = Number.parseInt(value, 10);
  return port >= 1 && port <= MAX_PORT ? port : null;
};

const portInput = (value: string) => value.replace(/\D/g, '').slice(0, 5);

export const newTunnelDraft = (): TunnelDraft => ({
  id: crypto.randomUUID(),
  localPort: '',
  remoteHost: DEFAULT_REMOTE_HOST,
  remotePort: '',
});

export const duplicateLocalPorts = (tunnels: TunnelDraft[]) => {
  const seen = new Set<number>();
  const duplicates = new Set<number>();
  for (const tunnel of tunnels) {
    const port = parsePort(tunnel.localPort);
    if (port === null) {
      continue;
    }
    if (seen.has(port)) {
      duplicates.add(port);
    }
    seen.add(port);
  }
  return duplicates;
};

export const isTunnelValid = (tunnel: TunnelDraft) =>
  parsePort(tunnel.localPort) !== null && parsePort(tunnel.remotePort) !== null && tunnel.remoteHost.trim() !== '';

type TunnelFieldsProps = {
  tunnels: TunnelDraft[];
  onChange: (tunnels: TunnelDraft[]) => void;
};

export const TunnelFields = ({ tunnels, onChange }: TunnelFieldsProps) => {
  const { messages } = useI18n();
  const text = messages.dialog;
  const duplicates = duplicateLocalPorts(tunnels);

  const update = (id: string, changes: Partial<TunnelDraft>) =>
    onChange(tunnels.map((tunnel) => (tunnel.id === id ? { ...tunnel, ...changes } : tunnel)));

  return (
    <fieldset className="field">
      <legend className="field__label">{text.tunnels}</legend>
      {tunnels.length > 0 && (
        <div className="tunnels">
          <div className="tunnels__row tunnels__row--head" aria-hidden="true">
            <span>{text.tunnelLocal}</span>
            <span />
            <span>{text.tunnelRemote}</span>
            <span>{text.tunnelRemotePort}</span>
            <span />
          </div>
          {tunnels.map((tunnel, index) => {
            const number = index + 1;
            const localPort = parsePort(tunnel.localPort);
            const isDuplicate = localPort !== null && duplicates.has(localPort);
            return (
              <div key={tunnel.id} className="tunnels__row">
                <input
                  className="input mono"
                  inputMode="numeric"
                  placeholder="5432"
                  aria-label={text.tunnelLocalPortLabel(number)}
                  aria-invalid={tunnel.localPort !== '' && (localPort === null || isDuplicate)}
                  value={tunnel.localPort}
                  onChange={(event) => update(tunnel.id, { localPort: portInput(event.target.value) })}
                />
                <Icon name="chevron" size={14} className="tunnels__arrow" />
                <input
                  className="input mono"
                  aria-label={text.tunnelRemoteHostLabel(number)}
                  aria-invalid={tunnel.remoteHost.trim() === ''}
                  value={tunnel.remoteHost}
                  onChange={(event) => update(tunnel.id, { remoteHost: event.target.value })}
                />
                <input
                  className="input mono"
                  inputMode="numeric"
                  placeholder="5432"
                  aria-label={text.tunnelRemotePortLabel(number)}
                  aria-invalid={tunnel.remotePort !== '' && parsePort(tunnel.remotePort) === null}
                  value={tunnel.remotePort}
                  onChange={(event) => update(tunnel.id, { remotePort: portInput(event.target.value) })}
                />
                <button
                  type="button"
                  className="button button--ghost button--icon"
                  aria-label={text.removeTunnel(number)}
                  onClick={() => onChange(tunnels.filter((candidate) => candidate.id !== tunnel.id))}
                >
                  <Icon name="close" size={13} strokeWidth={2.2} />
                </button>
              </div>
            );
          })}
        </div>
      )}
      {[...duplicates].map((port) => (
        <p key={port} className="field__help field__help--warning" role="status">
          {text.tunnelDuplicatePort(port)}
        </p>
      ))}
      <div className="tunnels__footer">
        <button type="button" className="button button--ghost" onClick={() => onChange([...tunnels, newTunnelDraft()])}>
          <Icon name="plus" size={14} strokeWidth={2.4} />
          {text.addTunnel}
        </button>
      </div>
      <p className="field__help">{text.tunnelsHelp}</p>
    </fieldset>
  );
};
