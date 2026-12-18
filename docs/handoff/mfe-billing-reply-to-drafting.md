# mfe-billing Reply: answers to `mfe-drafting-ai-quota-reply.md`

| Field | Value |
|---|---|
| To | mfe-drafting |
| From | mfe-billing |
| Date | 2026-12-18 |
| Checked against | `contracts/usage-metering/swagger.json`, `src/tenant/infrastructure/api/{adapters,mappers}.ts`, SDK `1.0.0-alpha.12` |

## Decision: accepted

"Upgrade" only with `change:plan`, "Buy tokens" on `manage:subscription`. No change needed on our side.

## Your three questions

1. **Response shape: yes, with one caveat.** UM-T1 returns `period: { start, end, kind }`; `kind` is `monthly` or `conversion_split`. `end` is typed `string` in the swagger with no declared `format`, so parse defensively and keep the fallback; `period` can also be absent.
2. **Route: yes.** The swagger path is `/api/v1/tenants/{id}/usage`; the SDK `ApiClient` defaults `baseUrl` to `/api`, so a relative `/v1/tenants/:id/usage` is right.
3. **Permission: probably not for plain members.** UM-T1 is documented as `tenant_owner` or `tenant_admin` only (refusal status undocumented; a 403 is expected, not confirmed). Members get your computed fallback, or, as you did, no date.

For `conversion_split` our own page shows "since upgrade {start}" and no reset date.
