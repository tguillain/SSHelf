import { open as pickFile, save as pickDestination } from '@tauri-apps/plugin-dialog';
import { useEffect, useRef, useState } from 'react';
import { listPrivateKeys, readBackup, writeBackup } from '../backend';
import type { Connection } from '../connections/types';
import { useI18n } from '../i18n/useI18n';
import type { Snippet } from '../snippets/types';
import { Icon } from '../ui/Icon';
import { backupFileName, buildBackup, missingKeys, parseBackup, planImport, type ImportPlan } from './backup';

type BackupSectionProps = {
  connections: Connection[];
  snippets: Snippet[];
  isHighlighted: boolean;
  onImport: (plan: ImportPlan) => void;
};

type Outcome =
  | { kind: 'exported'; file: string; servers: number; snippets: number }
  | { kind: 'imported'; file: string; plan: ImportPlan; missing: { keyName: string; servers: string[] }[] }
  | { kind: 'error'; message: string };

const FILTERS = [{ name: 'SSHelf backup', extensions: ['json'] }];

const fileNameOf = (path: string) => path.split(/[\\/]/).pop() ?? path;

export const BackupSection = ({ connections, snippets, isHighlighted, onImport }: BackupSectionProps) => {
  const { messages } = useI18n();
  const text = messages.settings.backup;
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [isBusy, setBusy] = useState(false);
  const sectionRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (isHighlighted) {
      sectionRef.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [isHighlighted]);

  const run = async (task: () => Promise<Outcome | null>) => {
    setBusy(true);
    try {
      const result = await task();
      if (result) {
        setOutcome(result);
      }
    } catch (error) {
      setOutcome({ kind: 'error', message: String(error) });
    } finally {
      setBusy(false);
    }
  };

  const handleExport = () =>
    run(async () => {
      const now = new Date();
      const path = await pickDestination({ defaultPath: backupFileName(now), filters: FILTERS });
      if (!path) {
        return null;
      }
      await writeBackup(path, `${JSON.stringify(buildBackup(connections, snippets, now), null, 2)}\n`);
      return { kind: 'exported', file: fileNameOf(path), servers: connections.length, snippets: snippets.length };
    });

  const handleImport = () =>
    run(async () => {
      const path = await pickFile({ multiple: false, directory: false, filters: FILTERS });
      if (typeof path !== 'string') {
        return null;
      }
      const parsed = parseBackup(await readBackup(path));
      if (!parsed.ok) {
        return { kind: 'error', message: parsed.reason === 'newer' ? text.newer : text.notBackup };
      }
      const plan = planImport(connections, snippets, parsed.connections, parsed.snippets, () => crypto.randomUUID());
      onImport(plan);
      const privateKeys = await listPrivateKeys().catch(() => null);
      return {
        kind: 'imported',
        file: fileNameOf(path),
        plan,
        missing: privateKeys ? missingKeys(plan.connections, privateKeys) : [],
      };
    });

  return (
    <section className="settings__section" aria-labelledby="settings-backup" ref={sectionRef}>
      <h3 id="settings-backup" className="settings__heading">
        {text.title}
      </h3>
      <p className="field__help">{text.help}</p>
      <p className="field__help">{messages.status.savedServers(connections.length)}</p>
      <div className="backup__actions">
        <button type="button" className="button button--secondary" disabled={isBusy} onClick={() => void handleExport()}>
          <Icon name="upload" size={14} />
          {text.export}
        </button>
        <button type="button" className="button button--secondary" disabled={isBusy} onClick={() => void handleImport()}>
          <Icon name="download" size={14} />
          {text.import}
        </button>
      </div>
      {outcome && (
        <div className={`backup__outcome${outcome.kind === 'error' ? ' backup__outcome--error' : ''}`} role="status">
          <Icon name={outcome.kind === 'error' ? 'warning' : 'check'} size={15} />
          <div>
            {outcome.kind === 'error' && <p>{text.failed(outcome.message)}</p>}
            {outcome.kind === 'exported' && <p>{text.exported(outcome.servers, outcome.snippets, outcome.file)}</p>}
            {outcome.kind === 'imported' && (
              <>
                <p>
                  <strong>{text.importedFrom(outcome.file)}</strong>
                  <br />
                  {text.added(outcome.plan.connections.length, outcome.plan.snippets.length)}
                </p>
                {outcome.plan.alreadyHere.length > 0 && (
                  <p className="backup__detail">{text.alreadyHere(outcome.plan.alreadyHere.join(', '))}</p>
                )}
                {outcome.missing.map(({ keyName, servers }) => (
                  <p key={keyName} className="backup__warning">
                    {text.missingKey(keyName, servers.join(', '))}
                  </p>
                ))}
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
