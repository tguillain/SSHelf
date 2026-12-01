import { canJumpThrough, resolveRoute } from '../connections/route';
import type { Connection } from '../connections/types';
import { useI18n } from '../i18n/useI18n';
import { Icon } from '../ui/Icon';

type JumpFieldProps = {
  connectionId: string | null;
  jumpVia: string;
  connections: Connection[];
  target: string;
  onChange: (jumpVia: string) => void;
};

const NEW_CONNECTION = '\u0000new';

export const JumpField = ({ connectionId, jumpVia, connections, target, onChange }: JumpFieldProps) => {
  const { messages } = useI18n();
  const text = messages.dialog;
  const connectionsById = new Map(connections.map((connection) => [connection.id, connection]));
  const choices = connections.filter((candidate) => canJumpThrough(connectionId ?? NEW_CONNECTION, candidate, connectionsById));
  const chosen = connectionsById.get(jumpVia) ?? null;
  const chain = chosen ? resolveRoute(chosen, connectionsById) : null;
  const hops = chosen && chain?.ok ? [...chain.route, chosen] : [];

  return (
    <div className="field">
      <label htmlFor="connection-jump" className="field__label">
        {text.jumpVia}
      </label>
      <select id="connection-jump" className="input" value={jumpVia} onChange={(event) => onChange(event.target.value)}>
        <option value="">{text.jumpNone}</option>
        {choices.map((choice) => (
          <option key={choice.id} value={choice.id}>
            {choice.name} ({choice.user}@{choice.host})
          </option>
        ))}
        {jumpVia !== '' && !chosen && <option value={jumpVia}>{text.jumpDeleted}</option>}
      </select>
      {hops.length > 0 && (
        <p className="jump__route" aria-label={text.jumpRouteLabel}>
          <span>{text.jumpThisComputer}</span>
          {hops.map((hop) => (
            <span key={hop.id} className="jump__hop">
              <Icon name="chevron" size={12} className="jump__arrow" />
              <span className="jump__name">{hop.name}</span>
            </span>
          ))}
          <Icon name="chevron" size={12} className="jump__arrow" />
          <span className="mono">{target}</span>
        </p>
      )}
      {chosen && <p className="field__help">{text.jumpHelp(chosen.name)}</p>}
    </div>
  );
};
