// The viewer's header marker (D-04, UI-SPEC "Header"): a 24px chip, plain text and not a button. It is neutral on
// purpose; accent is reserved for the primary action, which a viewer does not have.
export default function ViewOnlyBadge() {
  return (
    <span
      title="You can view this roadmap but not change it."
      className="inline-flex h-6 items-center rounded-sm border border-border bg-bg-secondary px-2 text-12 font-600 text-text-dark"
    >
      View only
    </span>
  )
}
