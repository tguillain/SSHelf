import { useState, type FormEvent } from 'react';
import { AUTH_METHOD_ORDER, ENVIRONMENT_ORDER } from '../connections/environments';
import type { AuthMethod, Connection, Environment } from '../connections/types';
import { useI18n } from '../i18n/useI18n';
import { Overlay } from '../ui/Overlay';
import { Segmented } from '../ui/Segmented';
import { SelectField } from '../ui/SelectField';
import { JumpField } from './JumpField';
import {
  draftFromTunnel,
  duplicatePorts,
  isTunnelValid,
  TunnelFields,
  tunnelFromDraft,
  type TunnelDraft,
} from './TunnelFields';

export type DialogMode = 'create' | 'edit';

type ConnectionDialogProps = {
  mode: DialogMode;
  initial: Connection | null;
  privateKeys: string[];
  connections: Connection[];
  onCancel: () => void;
  onSave: (connection: Connection) => void;
};

type Draft = {
  name: string;
  host: string;
  port: string;
  user: string;
  environment: Environment;
  auth: AuthMethod;
  keyName: string;
  tunnels: TunnelDraft[];
  jumpVia: string;
};

const DEFAULT_KEY = 'id_ed25519';
const MAX_PORT = 65535;

const draftFrom = (connection: Connection): Draft => ({
  name: connection.name,
  host: connection.host,
  port: String(connection.port),
  user: connection.user,
  environment: connection.environment,
  auth: connection.auth,
  keyName: connection.keyName,
  tunnels: (connection.tunnels ?? []).map(draftFromTunnel),
  jumpVia: connection.jumpVia ?? '',
});

export const ConnectionDialog = ({ mode, initial, privateKeys, connections, onCancel, onSave }: ConnectionDialogProps) => {
  const { messages } = useI18n();
  const knownKeys = privateKeys.length > 0 ? privateKeys : [DEFAULT_KEY];
  const keyChoices =
    initial && initial.auth === 'key' && !knownKeys.includes(initial.keyName) ? [initial.keyName, ...knownKeys] : knownKeys;
  const [draft, setDraft] = useState<Draft>(() =>
    initial
      ? draftFrom(initial)
      : {
          name: '',
          host: '',
          port: '22',
          user: '',
          environment: 'perso',
          auth: 'key',
          keyName: keyChoices[0],
          tunnels: [],
          jumpVia: '',
        },
  );

  const update = <Field extends keyof Draft>(field: Field, value: Draft[Field]) =>
    setDraft((current) => ({ ...current, [field]: value }));

  const port = Number.parseInt(draft.port, 10);
  const isPortValid = port >= 1 && port <= MAX_PORT;
  const trimmedUser = draft.user.trim();
  const hasUppercaseUser = trimmedUser !== trimmedUser.toLowerCase();
  const areTunnelsValid = draft.tunnels.every(isTunnelValid) && duplicatePorts(draft.tunnels).length === 0;
  const canSave = draft.name.trim() !== '' && draft.host.trim() !== '' && isPortValid && areTunnelsValid;

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!canSave) {
      return;
    }
    onSave({
      id: mode === 'edit' && initial ? initial.id : crypto.randomUUID(),
      name: draft.name.trim(),
      host: draft.host.trim(),
      port,
      user: draft.user.trim() || 'root',
      environment: draft.environment,
      auth: draft.auth,
      keyName: draft.keyName,
      tunnels: draft.tunnels.map(tunnelFromDraft),
      jumpVia: draft.jumpVia === '' ? undefined : draft.jumpVia,
    });
  };

  return (
    <Overlay onDismiss={onCancel}>
      <form
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="connection-dialog-title"
        onSubmit={handleSubmit}
      >
        <h2 id="connection-dialog-title" className="dialog__title dialog__header">
          {mode === 'edit' ? messages.dialog.editTitle : messages.dialog.title}
        </h2>

        <div className="dialog__body">
          <div className="card">
            <div className="card__row">
              <label htmlFor="connection-name" className="card__label">
                {messages.dialog.name}
              </label>
              <input
                id="connection-name"
                className="input input--wide"
                placeholder={messages.dialog.namePlaceholder}
                autoFocus
                value={draft.name}
                onChange={(event) => update('name', event.target.value)}
              />
            </div>
            <div className="card__row">
              <label htmlFor="connection-host" className="card__label">
                {messages.dialog.host}
              </label>
              <input
                id="connection-host"
                className="input input--wide mono"
                placeholder={messages.dialog.hostPlaceholder}
                value={draft.host}
                onChange={(event) => update('host', event.target.value)}
              />
            </div>
            <div className="card__row">
              <label htmlFor="connection-port" className="card__label">
                {messages.dialog.port}
              </label>
              <input
                id="connection-port"
                className="input input--port mono"
                inputMode="numeric"
                aria-invalid={!isPortValid}
                value={draft.port}
                onChange={(event) => update('port', event.target.value.replace(/\D/g, '').slice(0, 5))}
              />
            </div>
            <div className="card__row">
              <label htmlFor="connection-user" className="card__label">
                {messages.dialog.user}
              </label>
              <input
                id="connection-user"
                className="input input--wide mono"
                placeholder="root"
                value={draft.user}
                aria-describedby={hasUppercaseUser ? 'connection-user-warning' : undefined}
                onChange={(event) => update('user', event.target.value)}
              />
            </div>
          </div>
          {hasUppercaseUser && (
            <p id="connection-user-warning" className="footnote footnote--warning" role="status">
              {messages.dialog.userCaseWarning(trimmedUser.toLowerCase())}
            </p>
          )}

          <div className="dialog__group">
            <div className="card">
              <div className="card__row">
                <span className="card__label">{messages.dialog.group}</span>
                <Segmented
                  label={messages.dialog.group}
                  value={draft.environment}
                  options={ENVIRONMENT_ORDER.map((environment) => ({ value: environment, label: messages.environments[environment].name }))}
                  onChange={(environment) => update('environment', environment)}
                />
              </div>
              <div className="card__row">
                <span className="card__label">{messages.dialog.authentication}</span>
                <Segmented
                  label={messages.dialog.authentication}
                  value={draft.auth}
                  options={AUTH_METHOD_ORDER.map((method) => ({ value: method, label: messages.auth.methods[method] }))}
                  onChange={(method) => update('auth', method)}
                />
              </div>
              {draft.auth === 'key' && (
                <div className="card__row">
                  <label htmlFor="connection-key" className="card__label">
                    {messages.dialog.privateKey}
                  </label>
                  <SelectField id="connection-key" className="mono" value={draft.keyName} onChange={(keyName) => update('keyName', keyName)}>
                    {keyChoices.map((key) => (
                      <option key={key} value={key}>
                        ~/.ssh/{key}
                      </option>
                    ))}
                  </SelectField>
                </div>
              )}
            </div>
            {draft.auth === 'password' && <p className="footnote">{messages.dialog.passwordHelp}</p>}
            {draft.auth === 'agent' && <p className="footnote">{messages.dialog.agentHelp}</p>}
            {draft.environment === 'prod' && <p className="footnote">{messages.dialog.productionHint}</p>}
          </div>

          <JumpField
            connectionId={mode === 'edit' && initial ? initial.id : null}
            jumpVia={draft.jumpVia}
            connections={connections}
            target={`${draft.host.trim() || '…'}:${draft.port || '22'}`}
            onChange={(jumpVia) => update('jumpVia', jumpVia)}
          />
          <TunnelFields tunnels={draft.tunnels} onChange={(tunnels) => update('tunnels', tunnels)} />
        </div>

        <div className="dialog__footer">
          <button type="button" className="button button--secondary" onClick={onCancel}>
            {messages.dialog.cancel}
          </button>
          <button type="submit" className="button button--primary" disabled={!canSave}>
            {mode === 'edit' ? messages.dialog.update : messages.dialog.save}
          </button>
        </div>
      </form>
    </Overlay>
  );
};
