---
name: Bug report
about: Report a defect in mfe-billing (plan and billing, usage, seats, add-ons, invoices, the operator billing console, navigation, module federation, or static hosting)
title: '[BUG] '
labels: bug
assignees: ''
---

## Description
A clear description of the bug.

## Version
`mfe-billing` image tag / commit SHA, and which remote:
- [ ] `billing` (tenant)
- [ ] `billing-operator` (operator)

## Environment
- [ ] Local dev (`npm run dev:tenant` / `npm run dev:operator`, or the mock backend)
- [ ] Docker image
- [ ] Staging
- [ ] Production

## Affected area
- [ ] Plan and limits
- [ ] Usage and token add-ons
- [ ] Seats (buy, reduce)
- [ ] Invoices and payment, return from the payment page
- [ ] Subscription history
- [ ] Operator console (subscription, invoices, entitlements, shortfalls, reconciliation, price book, certifications, reports)
- [ ] Module Federation expose (`billing/App`, `billing-operator/App`)
- [ ] Static hosting (nginx)

## Steps to reproduce
1.
2.
3.

## Expected behaviour
What you expected to happen.

## Actual behaviour
What actually happened. Include the browser console output and the failing request's `requestId`.

```
// paste relevant console or network error here (never card data or tokens)
```

## Additional context
Browser, shell origin, the environment's `/config/runtime.json`, related issues.
