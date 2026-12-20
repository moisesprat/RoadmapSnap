// Class strings shared by the SaaS chrome (header, side panel, dialogs). Every chrome component imports from here
// instead of retyping a string, which is where Phase 2's drift came from. Built only from the UI-SPEC scale: text
// 12/14/18, weights 400/600, spacing 1/2/4/6/8/12/16, 32px controls and a 2px accent outline on :focus-visible.

const focusRing = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'
const disabled = 'disabled:cursor-not-allowed disabled:opacity-50'

/** The filled accent button: Save changes, Add deliverable. */
export const primaryButton = `h-8 rounded-sm bg-accent px-4 text-14 font-600 text-on-accent hover:brightness-90 ${focusRing} ${disabled}`

/** The outlined button: Discard changes, Keep editing. */
export const secondaryButton = `h-8 rounded-sm border border-border bg-bg-white px-4 text-14 font-400 text-text-dark hover:bg-bg-secondary ${focusRing} ${disabled}`

/** The filled destructive button of a confirm dialog. */
export const dangerButton = `h-8 rounded-sm bg-danger px-4 text-14 font-600 text-on-accent hover:brightness-90 ${focusRing} ${disabled}`

/** A destructive action that is text only: Delete deliverable in the panel footer, Remove on a dependency row. */
export const textDangerButton = `h-8 rounded-sm px-2 text-14 font-400 text-danger-text hover:underline ${focusRing} ${disabled}`

/** A neutral action that is text only: Clear date next to a date input. */
export const textButton = `h-8 shrink-0 rounded-sm px-2 text-14 font-400 text-text-dark hover:underline ${focusRing} ${disabled}`

/** An icon-only 32px action: Move up and Move down in a groups row. The accessible name comes from aria-label. */
export const iconButton = `flex h-8 w-8 shrink-0 items-center justify-center rounded-sm text-text-dark hover:bg-bg-secondary ${focusRing} ${disabled}`

/** Text input, select and date input. */
export const fieldInput = `h-8 w-full rounded-sm border border-border bg-bg-white px-2 text-14 font-400 text-text-dark placeholder:text-text-light ${focusRing} ${disabled}`

/** Multi-line text input (the tag list), which wraps long text instead of scrolling it sideways. */
export const fieldTextarea = `min-h-16 w-full resize-y rounded-sm border border-border bg-bg-white p-2 text-14 font-400 text-text-dark placeholder:text-text-light ${focusRing} ${disabled}`

/** The label above a field. */
export const fieldLabel = 'text-12 font-600 text-text-dark'

/**
 * The surface every native dialog shares: fill, text, shadow, backdrop and border color. Placement, size, radius and
 * border width stay with each dialog (a centered one adds `w-full max-w-lg rounded-lg border`; the side panel adds
 * `border-l`), so no two utilities of one property compete.
 */
export const dialogShell = 'border-border bg-bg-white p-0 text-text-dark shadow-xl backdrop:bg-black/40'

/** The id of the header's Add deliverable button: where focus goes when the row that opened an action no longer exists. */
export const ADD_DELIVERABLE_ID = 'add-deliverable-button'
