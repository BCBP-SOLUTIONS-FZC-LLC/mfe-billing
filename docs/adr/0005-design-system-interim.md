# ADR 0005: the shell's master CSS until platform-design-system exists

Status: accepted (interim)

**Context.** The constitution requires every UI component from `platform-design-system`. That repository does not exist yet.

**Decision.** Both remotes take their tokens and component classes from web-shell's master CSS (Tailwind 4 with the shell's variables, `--shell-*`); there are no local theme files and no daisyUI plugin (the changelog entry for 2026-12-18). Pages and components are written against those classes, so a later move to design-system components replaces markup in one place per component. Fallbacks for a standalone page meet WCAG AA contrast on their own (the axe job covers it).

**Consequences.** Deploy web-shell first when the master CSS changes. When `platform-design-system` ships, replace per component and remove the local component classes.
