'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const {
  parsePrometheus,
  buildMermaidRoutes,
  buildAuditMarkdown,
  buildDiffMarkdown,
  buildInventoryCsv,
  buildRuleBookMarkdown,
} = require('../src/prometheus');
const { PrometheusViewModel } = require('../src/view');
const { editorHtml, csp } = require('../src/html');

test('parses sample prometheus.yml with scrape jobs, duplicate job, insecure TLS and plaintext token', () => {
  const buf = fs.readFileSync(path.join(__dirname, '..', 'samples', 'prometheus.yml'));
  const parsed = parsePrometheus(buf, 'prometheus.yml');
  assert.equal(parsed.fileKind, 'prometheus');
  assert.equal(parsed.stats.scrapeJobCount, 3);
  const rules = new Set(parsed.findings.map((f) => f.rule));
  assert.ok(rules.has('insecure-tls-skip-verify'));
  assert.ok(rules.has('plaintext-secret'));
  assert.ok(rules.has('duplicate-job-name'));

  // Plaintext token must be redacted in attrs
  const apiRow = parsed.rows.find((r) => r.kind === 'scrape_job' && r.name === 'api-gateway');
  const tokAttr = apiRow.attrs.find((a) => a.key === 'bearer_token');
  assert.equal(tokAttr.value, '***REDACTED***');
});

test('parses sample alerts.rules.yml and flags missing for: and severity label', () => {
  const buf = fs.readFileSync(path.join(__dirname, '..', 'samples', 'alerts.rules.yml'));
  const parsed = parsePrometheus(buf, 'alerts.rules.yml');
  assert.equal(parsed.fileKind, 'rules');
  assert.equal(parsed.stats.alertRuleCount, 2);
  assert.equal(parsed.stats.recordRuleCount, 1);
  const rules = new Set(parsed.findings.map((f) => f.rule));
  assert.ok(rules.has('missing-for-duration'));
  assert.ok(rules.has('missing-severity-label'));
  assert.ok(rules.has('missing-runbook-annotation'));
});

test('parses sample alertmanager.yml with route tree, receivers, unknown receiver and masked webhook', () => {
  const buf = fs.readFileSync(path.join(__dirname, '..', 'samples', 'alertmanager.yml'));
  const parsed = parsePrometheus(buf, 'alertmanager.yml');
  assert.equal(parsed.fileKind, 'alertmanager');
  assert.equal(parsed.stats.routeCount, 3);
  assert.equal(parsed.stats.receiverCount, 2);
  const rules = new Set(parsed.findings.map((f) => f.rule));
  assert.ok(rules.has('unknown-receiver'));
  assert.ok(rules.has('plaintext-secret'));
  const graph = buildMermaidRoutes(parsed);
  assert.match(graph, /flowchart TD/);
  assert.match(graph, /pagerduty-oncall/);
});

test('passes hardened prometheus.yml with zero findings', () => {
  const clean = [
    'global:',
    '  scrape_interval: 15s',
    'scrape_configs:',
    '  - job_name: node',
    '    scheme: https',
    '    bearer_token_file: /var/run/secrets/token',
    '    static_configs:',
    '      - targets: ["node-1:9100"]',
  ].join('\n');
  const parsed = parsePrometheus(clean, 'prometheus.yml');
  assert.equal(parsed.findings.length, 0);
  assert.equal(parsed.stats.scrapeJobCount, 1);
});

test('PrometheusViewModel filters by kind, status and search text', () => {
  const buf = fs.readFileSync(path.join(__dirname, '..', 'samples', 'prometheus.yml'));
  const parsed = parsePrometheus(buf, 'prometheus.yml');
  const vm = new PrometheusViewModel(parsed, 'prometheus.yml', buf.length);
  assert.equal(vm.setFilter({ text: '', status: 'scrape_job' }), 3);
  assert.ok(vm.setFilter({ text: '', status: 'error' }) >= 2);
  assert.equal(vm.setFilter({ text: 'prometheus', status: 'scrape_job' }), 1);
  const det = vm.detail(1);
  assert.ok(det && det.kind === 'global');
});

test('Pro report builders produce audit, diff, CSV and runbook Markdown with secrets masked', () => {
  const leftBuf = fs.readFileSync(path.join(__dirname, '..', 'samples', 'prometheus.yml'));
  const left = parsePrometheus(leftBuf, 'prometheus.yml');
  const right = parsePrometheus('scrape_configs:\n  - job_name: prometheus\n    static_configs:\n      - targets: ["localhost:9090"]\n', 'prod.yml');
  const audit = buildAuditMarkdown([{ fileName: 'prometheus.yml', parsed: left }]);
  assert.match(audit, /Prometheus & Alertmanager Observability Audit/);
  assert.match(audit, /duplicate-job-name/);
  const diff = buildDiffMarkdown('prometheus.yml', left, 'prod.yml', right);
  assert.match(diff, /Prometheus & Alertmanager Config Comparison/);
  assert.doesNotMatch(diff, /prom_live_example_token_991/);
  const csv = buildInventoryCsv(left);
  assert.match(csv, /^kind,line,name,group,details,targets_or_labels,status/);
  const book = buildRuleBookMarkdown(left, 'prometheus.yml');
  assert.match(book, /```mermaid/);
});

test('editorHtml enforces strict CSP with nonce and no unsafe-inline', () => {
  const html = editorHtml({ cspSource: 'vscode-webview://test', script: 'v.js', styleUri: 'v.css', title: 'prometheus.yml', nonce: 'prom123' });
  assert.match(html, /default-src 'none'/);
  assert.match(html, /script-src 'nonce-prom123'/);
  assert.doesNotMatch(csp('vscode-webview://test', 'prom123'), /unsafe-inline/);
});
