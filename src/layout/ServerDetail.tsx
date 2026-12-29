import { writeText } from '@tauri-apps/plugin-clipboard-manager';
import { useEffect, useState } from 'react';
import type { Connection, Tunnel } from '../connections/types';
import { formatBackendMessage } from '../i18n/backendMessage';
import { useI18n } from '../i18n/useI18n';
import { describeForward } from '../tunnels/describeForward';
import type { TunnelRun } from '../tunnels/useTunnels';
import { Icon } from '../ui/Icon';

type ServerDetailProps = {
  connection: Connection;
  jumpName: string | null;
  run: TunnelRun | undefined;
  onConnect: () => void;
  onToggleTunnels: () => void;
};

const COPIED_MS = 1500;

export const ServerDetail = ({ connection, jumpName, run, onConnect, onToggleTunnels }: ServerDetailProps) => {
  const { messages } = useI18n();
  const text = messages.detail;
  const [copied, setCopied] = useState<string | null>(null);
  const tunnels = connection.tunnels ?? [];
  const isOn = run !== undefined && run.status !== 'failed';
  const isBusy = run?.status === 'connecting';

  useEffect(() => {
    if (!copied) {
      return;
    }
    const timer = window.setTimeout(() => setCopied(null), COPIED_MS);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const copy = (address: string) => {
    writeText(address)
      .then(() => setCopied(address))
      .catch((error: unknown) => console.warn('Clipboard write failed', error));
  };

  const facts: { label: string; value: string; isMono?: boolean }[] = [
    { label: messages.dialog.host, value: connection.host, isMono: true },
    { label: messages.dialog.port, value: String(connection.port), isMono: true },
    { label: messages.dialog.user, value: connection.user, isMono: true },
    {
      label: messages.dialog.authentication,
      value: connection.auth === 'key' ? `${messages.auth.methods.key}, ${connection.keyName}` : messages.auth.methods[connection.auth],
    },
    ...(connection.jumpVia ? [{ label: messages.dialog.jumpVia, value: jumpName ?? messages.dialog.jumpDeleted }] : []),
  ];

  const tunnelRow = (tunnel: Tunnel) => {
    const kind = tunnel.kind ?? 'local';
    const port = kind === 'remote' ? tunnel.remotePort : tunnel.localPort;
    const row = describeForward(kind, port, tunnel, messages.tunnels);
    const error = run?.forwards.find((forward) => forward.tunnelId === tunnel.id)?.error;
    const target = kind === 'socks' ? messages.dialog.tunnelSocksHint : row.target.replace(/^[→←] /, '');
    return (
      <div key={tunnel.id} className="card__row">
        <span className="detail__kind">{messages.dialog.tunnelKinds[kind]}</span>
        <button
          type="button"
          className="detail__address"
          aria-label={messages.tunnels.copyAddress(row.copy)}
          title={copied === row.copy ? messages.tunnels.copied : messages.tunnels.copyAddress(row.copy)}
          onClick={() => copy(row.copy)}
        >
          <span>{row.address}</span>
          {copied === row.copy && <Icon name="check" size={12} />}
        </button>
        <Icon name="chevron" size={12} className="card__arrow" />
        <span className={`detail__target${kind === 'socks' ? '' : ' mono'}`} title={target}>
          {error ? <span className="detail__error">{formatBackendMessage(messages.backend, error)}</span> : target}
        </span>
      </div>
    );
  };

  return (
    <div className="page detail">
      <div className="page__column">
        <div className="detail__head">
          <div className="detail__title">
            <h1>{connection.name}</h1>
            <div data-environment={connection.environment} className="detail__environment">
              {messages.environments[connection.environment].name}
            </div>
          </div>
          <button type="button" className="button button--primary button--large" onClick={onConnect}>
            {text.connect}
          </button>
        </div>
        <dl className="card">
          {facts.map((fact) => (
            <div key={fact.label} className="card__row">
              <dt className="card__label">{fact.label}</dt>
              <dd className={`detail__value${fact.isMono ? ' mono' : ''}`}>{fact.value}</dd>
            </div>
          ))}
        </dl>
        {tunnels.length > 0 && (
          <div className="card">
            <div className="card__row">
              <span className="card__label">{messages.dialog.tunnels}</span>
              {isBusy && <Icon name="spinner" size={14} strokeWidth={2.4} className="spin" />}
              <button
                type="button"
                role="switch"
                className="switch"
                aria-checked={isOn}
                aria-label={messages.connectionRow.tunnels(connection.name)}
                title={messages.connectionRow.tunnelStates[run?.status ?? 'off']}
                onClick={onToggleTunnels}
              />
            </div>
            {tunnels.map(tunnelRow)}
            {run?.error && <p className="card__row detail__error">{formatBackendMessage(messages.backend, run.error)}</p>}
          </div>
        )}
      </div>
    </div>
  );
};
