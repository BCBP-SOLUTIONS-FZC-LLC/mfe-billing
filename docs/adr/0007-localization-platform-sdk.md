# ADR 0007: localization through the platform SDK, not i18next

Status: accepted (the approved platform framework)

**Context.** The constitution requires i18next or an approved platform localization framework.

**Decision.** Strings go through the SDK's i18n (`useT`, wrapped as `useMsg`), with a catalogue per remote (`tenant/locales/en.json`, `operator/locales/en.json`, `shared` common messages), ICU parameters and plurals, no concatenated sentences. The architecture test fails on a literal word in JSX or a text attribute, on a missing key, and on an unused one.

**Consequences.** Adding a locale is a catalogue, not a code change. The remotes run on whatever locale the shell sets.
