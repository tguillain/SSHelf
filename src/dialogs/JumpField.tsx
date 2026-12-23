import { canJumpThrough, resolveRoute } from '../connections/route';
import type { Connection } from '../connections/types';
import { useI18n } from '../i18n/useI18n';
import { Icon } from '../ui/Icon';
import { SelectField } from '../ui/SelectField';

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
    <div className="dialog__group">
      <div className="card">
        <div className="card__row">
          <label htmlFor="connection-jump" className="card__label">
            {text.jumpVia}
          </label>
          <SelectField
            id="connection-jump"
            value={jumpVia}
            onChange={onChange}
            sizeTo={jumpVia === '' ? text.jumpNone : chosen?.name ?? text.jumpDeleted}
          >
            <option value="">{text.jumpNone}</option>
            {choices.map((choice) => (
              <option key={choice.id} value={choice.id}>
                {choice.name}
              </option>
            ))}
            {jumpVia !== '' && !chosen && <option value={jumpVia}>{text.jumpDeleted}</option>}
          </SelectField>
        </div>
      </div>
      {hops.length > 0 && chosen && (
        <p className="footnote jump__route" aria-label={text.jumpRouteLabel} title={text.jumpHelp(chosen.name)}>
          <span>{text.jumpThisComputer}</span>
          {hops.map((hop) => (
            <span key={hop.id} className="jump__hop">
              <Icon name="chevron" size={10} strokeWidth={2.2} />
              <span>{hop.name}</span>
            </span>
          ))}
          <Icon name="chevron" size={10} strokeWidth={2.2} />
          <span className="mono">{target}</span>
        </p>
      )}
    </div>
  );
};
