import { runCommand } from '../app/registry';
import { shortcutFor } from '../app/keymap';

/** The × in a panel's corner that hides it (View > Panels brings it back). */
export function PanelClose({ command, name }: { command: string; name: string }) {
  const keys = shortcutFor(command);
  return (
    <button
      className="panel-close"
      title={`Hide ${name}${keys ? ` (${keys})` : ''}. View > Panels shows it again.`}
      aria-label={`Hide ${name}`}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => runCommand(command)}
    >
      ×
    </button>
  );
}
