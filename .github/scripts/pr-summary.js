// Posts or updates a single PR comment summarising CI job results.
// Invoked by ci.yml via actions/github-script (keeps JS out of YAML).
const needs = JSON.parse(process.env.NEEDS_JSON || '{}');

function icon(r) {
  if (r === 'success') return '✅';
  if (r === 'skipped') return '⏭️';
  if (r === 'cancelled') return '🚫';
  return '❌';
}

const coveragePct = needs['validate-test']?.outputs?.pct;

// build-image, trivy and smoke each run for both images (tenant, operator); a matrix job's result is the
// worst of its legs.
const rows = [
  ['Tests, contracts, build, bundle budget', 'validate-test'],
  ['Coverage ≥ 95%', 'validate-test'],
  ['Lint, architecture, dependency audit & image pin', 'validate-quality'],
  ['Dependencies — OWASP Dependency-Check (CVSS ≥ 7)', 'validate-dependencies'],
  ['Image builds + Dockerfile lint (tenant, operator)', 'build-image'],
  ['Trivy CVE scan (tenant, operator)', 'trivy'],
  ['Smoke tests (tenant, operator)', 'smoke'],
  ['Browser tests — Playwright + axe (Chromium, WebKit)', 'browser'],
];

const table = rows
  .map(function (row) {
    const label = row[0];
    const key = row[1];
    const r = needs[key]?.result || 'skipped';
    const value =
      label === 'Coverage ≥ 95%' && coveragePct
        ? parseFloat(coveragePct).toFixed(1) + '%'
        : '`' + r + '`';
    return '| ' + icon(r) + ' | ' + label + ' | ' + value + ' |';
  })
  .join('\n');

const allPassed = rows.every(function (row) {
  return needs[row[1]]?.result === 'success';
});
const headline = allPassed
  ? '✅ All checks passed — ready to merge'
  : '❌ Some checks failed';

const marker = '<!-- ci-pr-summary -->';
const body = [
  marker,
  '## ' + headline,
  '',
  '| | Check | Result |',
  '|---|---|---|',
  table,
  '',
  '📦 Both images cached for `linux/amd64` · merges to `main` are pushed to GHCR and signed with Cosign',
  '🔍 [Security tab](https://github.com/' +
    context.repo.owner +
    '/' +
    context.repo.repo +
    '/security)',
].join('\n');

const { data: comments } = await github.rest.issues.listComments({
  ...context.repo,
  issue_number: context.issue.number,
});
const existing = comments.find(function (c) {
  return c.body?.startsWith(marker);
});

if (existing) {
  await github.rest.issues.updateComment({
    ...context.repo,
    comment_id: existing.id,
    body,
  });
} else {
  await github.rest.issues.createComment({
    ...context.repo,
    issue_number: context.issue.number,
    body,
  });
}
