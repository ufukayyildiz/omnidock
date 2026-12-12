import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AlertCircle, Check, Copy, Inbox, Loader2, X } from 'lucide-react';

export const date = (value?: number | null) =>
  value
    ? new Intl.DateTimeFormat('tr-TR', { dateStyle: 'short', timeStyle: 'short' }).format(value * 1000)
    : '—';
export const number = (value: number) => new Intl.NumberFormat('tr-TR').format(value);
const statuses: Record<string, [string, string]> = {
  delivered: ['Kabul edildi', 'success'],
  pending: ['Kuyrukta', 'muted'],
  processing: ['Gönderiliyor', 'blue'],
  retry: ['Tekrar bekliyor', 'warning'],
  failed: ['Başarısız', 'danger'],
};
export function Badge({
  status,
  children,
  tone = 'muted',
}: {
  status?: string;
  children?: ReactNode;
  tone?: string;
}) {
  const item = status ? statuses[status] : null;
  return (
    <span className={`badge ${item?.[1] || tone}`}>
      <span className="badge-dot" />
      {children || item?.[0] || status}
    </span>
  );
}
export function ErrorBox({ message }: { message?: string }) {
  return message ? (
    <div className="notice danger" role="alert">
      <AlertCircle size={17} />
      <span>{message}</span>
    </div>
  ) : null;
}
export function Loading() {
  return (
    <div className="loading" role="status">
      <Loader2 className="spin" size={19} /> Veriler yükleniyor…
    </div>
  );
}
export function Empty({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <div className="empty-icon">
        <Inbox size={24} />
      </div>
      <h3>{title}</h3>
      <p>{description}</p>
      {action}
    </div>
  );
}
export function PageTitle({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow: string;
  title: string;
  description: string;
  actions?: ReactNode;
}) {
  return (
    <div className="page-title">
      <div>
        <div className="eyebrow">{eyebrow}</div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      <div className="actions">{actions}</div>
    </div>
  );
}
export function Modal({
  title,
  children,
  onClose,
  wide = false,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = ref.current;
    element?.showModal();
    element?.querySelector<HTMLInputElement>('input, select, textarea')?.focus();
    return () => element?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={wide ? 'modal wide' : 'modal'}
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      aria-labelledby="dialog-title"
    >
      <div className="modal-head">
        <h2 id="dialog-title">{title}</h2>
        <button className="icon-button" aria-label="Kapat" onClick={onClose}>
          <X size={20} />
        </button>
      </div>
      <div className="modal-body">{children}</div>
    </dialog>
  );
}
export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}
export function CopyButton({ value, label = 'Kopyala' }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false),
    [error, setError] = useState('');
  return (
    <>
      <button
        type="button"
        className="button small"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            setCopied(true);
            setError('');
          } catch {
            setError('Kopyalanamadı. Metni seçerek kopyalayın.');
          }
        }}
      >
        {copied ? <Check size={14} /> : <Copy size={14} />}
        {copied ? 'Kopyalandı' : label}
      </button>
      {error && <small role="alert">{error}</small>}
    </>
  );
}
export function Submit({
  busy,
  disabled = false,
  children = 'Kaydet',
}: {
  busy: boolean;
  disabled?: boolean;
  children?: ReactNode;
}) {
  return (
    <button className="button primary" type="submit" disabled={busy || disabled}>
      {busy && <Loader2 size={16} className="spin" />}
      {busy ? 'İşleniyor…' : children}
    </button>
  );
}
