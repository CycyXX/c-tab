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
}

/** Modal dialog: Enter confirms, Escape cancels. onOk returning false keeps it open. */
export function Dialog({ title, children, onOk, okLabel = 'OK', wide, footer }: DialogProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const first = ref.current?.querySelector<HTMLElement>('[data-autofocus], input, select, button');
    first?.focus();
    if (first instanceof HTMLInputElement) first.select();
  }, []);

  const ok = () => {
    if (onOk) {
      if (onOk() === false) return;
    }
    closeDialog();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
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
      <div className={`modal ${wide ? 'wide' : ''}`} ref={ref} onKeyDown={onKeyDown} role="dialog" aria-label={title}>
        <div className="modal-title">{title}</div>
        <div className="modal-body">{children}</div>
        <div className="modal-footer">
          {footer}
          <span className="spacer" />
          <button onClick={closeDialog}>Cancel</button>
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
