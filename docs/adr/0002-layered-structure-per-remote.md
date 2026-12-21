# ADR 0002: the constitution's layers, once per remote, with a shared folder

Status: accepted

**Context.** The Frontend Architecture Constitution prescribes one `src/` tree (`app`, `presentation`, `application`, `domain`, `infrastructure`, `shared`). mfe-billing builds two remotes from one repo (ADR 0001): the tenant `billing` and the operator `billing-operator`, which must never share a bundle.

**Decision.** Each remote has its own `app`, `application`, `domain`, `infrastructure` and `presentation` under `src/tenant` and `src/operator`. What both use lives in `src/shared`, with the same layers (`shared/domain`, `shared/application`, `shared/infrastructure`, `shared/presentation`) plus `lib` and `styles`. `shared` imports neither remote; the remotes import each other never. `npm run arch-lint` and the rules test enforce it, and `bundle-isolation` fails the build if operator code reaches the tenant bundle. The constitution's `shared/{ui,hooks,types,constants,utilities}` folders are the target for `shared/lib` (roadmap phase 3). The one `window.location.assign` for the hosted-payment redirect stays in `shared/lib/hostedRedirect` behind the allow-list, as the only location sink (tested).

**Consequences.** Two trees of the same shape instead of one; shared changes rebuild both remotes. A reviewer reads one layer rule set for both.
