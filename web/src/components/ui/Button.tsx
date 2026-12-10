import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';

type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  ref?: Ref<HTMLButtonElement>;
  variant?: ButtonVariant;
  busy?: boolean;
  children: ReactNode;
}

const VARIANT_STYLES: Record<ButtonVariant, string> = {
  primary: 'bg-[var(--cb-primary)] text-[var(--cb-on-primary)] border-transparent hover:opacity-90',
  secondary:
    'bg-[var(--cb-surface)] text-[var(--cb-fg)] border-[var(--cb-control-border)] hover:bg-[var(--cb-bg)]',
  danger: 'bg-[var(--cb-danger)] text-white border-transparent hover:opacity-90',
  ghost: 'bg-transparent text-[var(--cb-fg)] border-transparent hover:bg-[var(--cb-bg)]',
};

export function Button({
  variant = 'secondary',
  busy = false,
  disabled,
  className = '',
  type = 'button',
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={`cb-touch inline-flex items-center justify-center gap-2 rounded-[8px] border px-4 py-2 text-sm font-medium transition-opacity disabled:cursor-not-allowed disabled:opacity-50 ${VARIANT_STYLES[variant]} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}
