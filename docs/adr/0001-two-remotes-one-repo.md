# ADR 0001: two remotes from one repo; TanStack Query; no global store

Status: accepted (pending review of LLD §22.1)

**Context.** The tenant billing pages and the operator console share domain rules (money, errors,
the purchase state machine) but must never share a bundle or an origin: operator code must not be
served to tenants.

**Decision.** One repository, two `BUILD_TARGET`s producing separate remotes (`billing`,
`billing-operator`) and images. `src/shared` holds only code both use; a CI scan rejects cross-bundle
leakage. Server state lives in TanStack Query (per-mount client, cleared on unmount); there is no
global client store, because nothing in billing is client-owned state worth sharing across screens.

**Consequences.** Two manifests and two deploy units. The shell must register both. Shared code
changes rebuild both remotes.
