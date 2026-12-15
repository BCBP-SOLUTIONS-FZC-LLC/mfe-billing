// The shared look of this remote's pages: the same classes mfe-dashboard and mfe-admin use (their
// presentation/theme/styles.ts), so an operator moving between the tenant and operator deployments sees one
// product: the card, the data table, the fields, the buttons and the page title. One place, so every page matches.
// web-shell restyles these (`shadow-dash`, `rounded-[18px]`) per theme, so keep the card string as it is.
export const card = 'rounded-[18px] border border-white/70 bg-aura-surface shadow-dash'
export const tableWrap = `${card} overflow-x-auto`
export const table = 'w-full min-w-[32rem] border-collapse text-start text-sm'
export const th = 'px-3 py-3 text-start text-xs font-semibold uppercase tracking-wide text-aura-muted'
export const tr = 'border-t border-aura-border transition-colors hover:bg-aura-hover'
export const td = 'px-3 py-3 align-middle'
export const tdMessage = 'px-4 py-8 text-center text-aura-muted'
// Fields: white, a thin border, a 6px radius, the border turns to the brand colour on focus.
export const input =
  'w-full rounded-md border border-aura-border bg-aura-surface px-3 py-2 text-sm font-normal text-aura-text outline-none ring-1 ring-transparent placeholder:font-normal placeholder:text-aura-placeholder placeholder:opacity-100 focus:border-aura-primary focus:ring-aura-primary/20'
export const pageTitle = 'text-xl font-semibold text-aura-text'
export const pageSubtitle = 'mt-1 text-sm text-aura-muted'
export const sectionTitle = 'text-base font-semibold text-aura-text'
// `bg-aura-secondary` (the violet that passes WCAG 2.1 AA with white text), as mfe-dashboard's primary button.
export const btnPrimary =
  'inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg bg-aura-secondary px-4 py-2 text-sm font-semibold text-white shadow-sm transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none'
export const btnOutline =
  'inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-aura-border bg-aura-surface px-3 py-1.5 text-sm font-medium text-aura-text transition-colors hover:bg-aura-hover disabled:cursor-not-allowed disabled:opacity-50'
// The filter drawer's form, as mfe-admin's: a group of fields under a small uppercase legend.
export const filterGroup = 'flex flex-col gap-3'
export const filterLegend = 'text-xs font-semibold uppercase tracking-wide text-aura-muted'
export const filterField = 'flex flex-col gap-1.5 text-sm font-medium text-aura-text'
// The page area inside the shell's frame, as mfe-operator's layout draws it. The bottom padding clears the environment chip.
export const page = 'min-h-[calc(100dvh-var(--shell-header-height,0px))] bg-aura-canvas p-4 pb-12 font-sans text-aura-text md:p-6 md:pb-12'
