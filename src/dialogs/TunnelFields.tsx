import { listenSide, type PortSide } from '../connections/tunnelSide';
import type { Tunnel, TunnelKind } from '../connections/types';
import { useI18n } from '../i18n/useI18n';
import { Icon } from '../ui/Icon';

export type TunnelDraft = {
  id: string;
  kind: TunnelKind;
  listenPort: string;
  host: string;
  targetPort: string;
};

const MAX_PORT = 65535;
const DEFAULT_HOST = 'localhost';
const TUNNEL_KINDS: TunnelKind[] = ['local', 'remote', 'socks'];

export const parsePort = (value: string) => {
  const port = Number.parseInt(value, 10);
  return port >= 1 && port <= MAX_PORT ? port : null;
};

const portInput = (value: string) => value.replace(/\D/g, '').slice(0, 5);

export const newTunnelDraft = (): TunnelDraft => ({
  id: crypto.randomUUID(),
  kind: 'local',
  listenPort: '',
  host: DEFAULT_HOST,
  targetPort: '',
});

export const draftFromTunnel = (tunnel: Tunnel): TunnelDraft => {
  const kind = tunnel.kind ?? 'local';
  if (kind === 'remote') {
    return {
      id: tunnel.id,
      kind,
      listenPort: String(tunnel.remotePort),
      host: tunnel.localHost ?? DEFAULT_HOST,
      targetPort: String(tunnel.localPort),
    };
  }
  return {
    id: tunnel.id,
    kind,
    listenPort: String(tunnel.localPort),
    host: kind === 'socks' ? DEFAULT_HOST : tunnel.remoteHost,
    targetPort: kind === 'socks' ? '' : String(tunnel.remotePort),
  };
};

export const tunnelFromDraft = (draft: TunnelDraft): Tunnel => {
  const listenPort = parsePort(draft.listenPort) ?? 0;
  const targetPort = parsePort(draft.targetPort) ?? 0;
  const host = draft.host.trim();
  switch (draft.kind) {
    case 'remote':
      return { id: draft.id, kind: 'remote', localPort: targetPort, localHost: host, remoteHost: '', remotePort: listenPort };
    case 'socks':
      return { id: draft.id, kind: 'socks', localPort: listenPort, localHost: DEFAULT_HOST, remoteHost: '', remotePort: 0 };
    case 'local':
      return { id: draft.id, kind: 'local', localPort: listenPort, localHost: DEFAULT_HOST, remoteHost: host, remotePort: targetPort };
  }
};

const portKey = (side: PortSide, port: number) => `${side}:${port}`;

export const duplicatePorts = (tunnels: TunnelDraft[]) => {
  const seen = new Set<string>();
  const duplicates = new Map<string, { side: PortSide; port: number }>();
  for (const tunnel of tunnels) {
    const port = parsePort(tunnel.listenPort);
    if (port === null) {
      continue;
    }
    const side = listenSide(tunnel.kind);
    const key = portKey(side, port);
    if (seen.has(key)) {
      duplicates.set(key, { side, port });
    }
    seen.add(key);
  }
  return [...duplicates.values()];
};

export const isTunnelValid = (tunnel: TunnelDraft) => {
  if (parsePort(tunnel.listenPort) === null) {
    return false;
  }
  return tunnel.kind === 'socks' || (parsePort(tunnel.targetPort) !== null && tunnel.host.trim() !== '');
};

type TunnelFieldsProps = {
  tunnels: TunnelDraft[];
  onChange: (tunnels: TunnelDraft[]) => void;
};

export const TunnelFields = ({ tunnels, onChange }: TunnelFieldsProps) => {
  const { messages } = useI18n();
  const text = messages.dialog;
  const duplicates = duplicatePorts(tunnels);
  const duplicateKeys = new Set(duplicates.map(({ side, port }) => portKey(side, port)));

  const update = (id: string, changes: Partial<TunnelDraft>) =>
    onChange(tunnels.map((tunnel) => (tunnel.id === id ? { ...tunnel, ...changes } : tunnel)));

  const changeKind = (tunnel: TunnelDraft, kind: TunnelKind) =>
    update(tunnel.id, { kind, host: tunnel.host.trim() === '' ? DEFAULT_HOST : tunnel.host });

  return (
    <fieldset className="field">
      <legend className="field__label">{text.tunnels}</legend>
      {tunnels.length > 0 && (
        <div className="tunnels">
          <div className="tunnels__row tunnels__row--head" aria-hidden="true">
            <span>{text.tunnelType}</span>
            <span>{text.tunnelListen}</span>
            <span />
            <span>{text.tunnelDestination}</span>
            <span>{text.tunnelTargetPort}</span>
            <span />
          </div>
          {tunnels.map((tunnel, index) => {
            const number = index + 1;
            const listenPort = parsePort(tunnel.listenPort);
            const isDuplicate = listenPort !== null && duplicateKeys.has(portKey(listenSide(tunnel.kind), listenPort));
            return (
              <div key={tunnel.id} className="tunnels__item">
                <div className="tunnels__row">
                  <select
                    className="input"
                    aria-label={text.tunnelTypeLabel(number)}
                    value={tunnel.kind}
                    onChange={(event) => {
                      const kind = TUNNEL_KINDS.find((candidate) => candidate === event.target.value);
                      if (kind) {
                        changeKind(tunnel, kind);
                      }
                    }}
                  >
                    {TUNNEL_KINDS.map((kind) => (
                      <option key={kind} value={kind}>
                        {text.tunnelKinds[kind]}
                      </option>
                    ))}
                  </select>
                  <input
                    className="input mono"
                    inputMode="numeric"
                    placeholder={tunnel.kind === 'socks' ? '1080' : tunnel.kind === 'remote' ? '8080' : '5432'}
                    aria-label={text.tunnelListenLabel(number, listenSide(tunnel.kind))}
                    aria-invalid={tunnel.listenPort !== '' && (listenPort === null || isDuplicate)}
                    value={tunnel.listenPort}
                    onChange={(event) => update(tunnel.id, { listenPort: portInput(event.target.value) })}
                  />
                  {tunnel.kind === 'socks' ? (
                    <span className="tunnels__socks">{text.tunnelSocksHint}</span>
                  ) : (
                    <>
                      <Icon name="chevron" size={14} className="tunnels__arrow" />
                      <input
                        className="input mono"
                        aria-label={text.tunnelHostLabel(number, tunnel.kind === 'remote' ? 'computer' : 'server')}
                        aria-invalid={tunnel.host.trim() === ''}
                        value={tunnel.host}
                        onChange={(event) => update(tunnel.id, { host: event.target.value })}
                      />
                      <input
                        className="input mono"
                        inputMode="numeric"
                        placeholder={tunnel.kind === 'remote' ? '3000' : '5432'}
                        aria-label={text.tunnelTargetPortLabel(number)}
                        aria-invalid={tunnel.targetPort !== '' && parsePort(tunnel.targetPort) === null}
                        value={tunnel.targetPort}
                        onChange={(event) => update(tunnel.id, { targetPort: portInput(event.target.value) })}
                      />
                    </>
                  )}
                  <button
                    type="button"
                    className="button button--ghost button--icon"
                    aria-label={text.removeTunnel(number)}
                    onClick={() => onChange(tunnels.filter((candidate) => candidate.id !== tunnel.id))}
                  >
                    <Icon name="close" size={13} strokeWidth={2.2} />
                  </button>
                </div>
                {tunnel.kind !== 'socks' && <p className="tunnels__caption">{text.tunnelCaptions[tunnel.kind]}</p>}
              </div>
            );
          })}
        </div>
      )}
      {duplicates.map(({ side, port }) => (
        <p key={portKey(side, port)} className="field__help field__help--warning" role="status">
          {text.tunnelDuplicatePort(port, side)}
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
