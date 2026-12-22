# ADR 0004: no Zustand

Status: accepted (deviation from the constitution)

**Context.** The constitution requires Zustand for client state (preferences, wizard state, drafts, filters).

**Decision.** mfe-billing has none that two screens share. Dialog and form state is local to the dialog; the operator action dialog's draft and the purchase resume token go to session storage through the `SessionStore` port (they must survive a redirect, which a store would not); filters live in the URL. TanStack Query holds server state and is cleared on unmount, so a signed-out user's billing data never outlives the remote.

**Consequences.** No extra store to keep in step. Revisit when client state appears that two screens share (a multi-step wizard, for example): add Zustand then, in `presentation/features`.
