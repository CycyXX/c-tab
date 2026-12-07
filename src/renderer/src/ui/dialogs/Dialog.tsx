import { useEffect, useRef, type ReactNode } from 'react';
import { setState } from '../../editor/store';

export function closeDialog() {
  setState({ dialog: null });
}

interface DialogProps {
  title: string;
  children: ReactNode;
  onOk?: () => void | boolean;
  okLabel?: string;
  wide?: boolean;
  footer?: ReactNode;
  /** Only the OK button (e.g. "Close"), for dialogs with nothing to cancel. */
  noCancel?: boolean;
}

const FOCUSABLE = 'input, select, textarea, button, [tabindex]:not([tabindex="-1"])';

/** Modal dialog: Enter confirms, Escape cancels. onOk returning false keeps it open. */
export function Dialog({ title, children, onOk, okLabel = 'OK', wide, footer, noCancel }: DialogProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Focus goes back where it was (the score) when the dialog closes.
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // The marked field first; otherwise the first field or button.
    const first =
      ref.current?.querySelector<HTMLElement>('[data-autofocus]') ?? ref.current?.querySelector<HTMLElement>('input, select, textarea, button');
    first?.focus();
    if (first instanceof HTMLInputElement) first.select();
    // Escape also works when a click left the focus outside the dialog's fields.
    const onWindowKey = (e: KeyboardEvent) => {
      const target = e.target instanceof Node ? e.target : null;
      if (e.key === 'Escape' && !(target && ref.current?.contains(target))) {
        e.preventDefault();
        closeDialog();
      }
    };
    window.addEventListener('keydown', onWindowKey);
    return () => {
      window.removeEventListener('keydown', onWindowKey);
      if (previous?.isConnected) previous.focus();
    };
  }, []);

  const ok = () => {
    if (onOk) {
      if (onOk() === false) return;
    }
    closeDialog();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Tab') {
      // Keep Tab inside the dialog (the window behind it is inactive).
      const items = [...(ref.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])].filter((el) => !el.hasAttribute('disabled'));
      if (items.length) {
        const i = items.indexOf(document.activeElement as HTMLElement);
        const next = e.shiftKey ? (i <= 0 ? items.length - 1 : i - 1) : i === items.length - 1 ? 0 : i + 1;
        e.preventDefault();
        items[next].focus();
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closeDialog();
    } else if (e.key === 'Enter' && !(e.target instanceof HTMLTextAreaElement) && !(e.target instanceof HTMLButtonElement)) {
      e.preventDefault();
      ok();
    }
    e.stopPropagation();
  };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && closeDialog()}>
      <div className={`modal ${wide ? 'wide' : ''}`} ref={ref} onKeyDown={onKeyDown} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-title">{title}</div>
        <div className="modal-body">{children}</div>
        <div className="modal-footer">
          {footer}
          <span className="spacer" />
          {!noCancel && <button onClick={closeDialog}>Cancel</button>}
          {onOk && (
            <button className="primary" onClick={ok}>
              {okLabel}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <span className="field-input">{children}</span>
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}
