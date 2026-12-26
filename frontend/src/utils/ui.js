/** Shared looks for buttons and form fields. */
const base = 'min-h-[40px] px-4 rounded-full text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 disabled:cursor-not-allowed'
export const BUTTON = {
  primary: `${base} bg-primary text-on-primary hover:bg-primary-fixed`,
  quiet: `${base} bg-surface-container-high text-on-surface border border-outline-variant/40 hover:bg-surface-container-highest`,
  danger: `${base} text-error border border-red-400/30 hover:bg-red-500/10`,
}

export const FIELD =
  'min-h-[40px] px-3 rounded-lg bg-surface-container-high border border-outline-variant/40 text-sm text-on-surface placeholder:text-on-surface-variant focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/30'
