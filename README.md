# Prometheus & Alertmanager View for VS Code

Inspect `prometheus.yml`, `prometheus.yaml`, `alertmanager.yml`, `alertmanager.yaml`, `*.rules.yml` and `*.alerts.yml` files right in VS Code without connecting to a Prometheus server or running `promtool`. Monitoring configs grow across scrape jobs, relabel rules, alerting expressions and nested Alertmanager routes where a missing `for:` duration, a missing `severity` label, `insecure_skip_verify: true`, a duplicate job name or a plaintext `bearer_token` is easy to overlook. This extension parses YAML locally in plain JavaScript with zero server calls.

![Prometheus & Alertmanager View showing scrape jobs, alert rules, routing tree and static findings](images/screenshot.png)

## What it opens

- `prometheus.yml`, `prometheus.yaml`, `alertmanager.yml`, `alertmanager.yaml`, `*.rules.yml` and `*.alerts.yml` files.
- Any open Prometheus or Alertmanager YAML file via the Command Palette or Explorer context menu (Open in Prometheus & Alertmanager View).
- Nothing to install, no Prometheus server or credentials required, nothing uploaded.

## The free part

- Scrape job table: lists every `scrape_configs` job with scrape interval, metrics path, scheme, target count and relabel config summary.
- Alert and recording rule explorer: displays every `alert` and `record` rule by group with PromQL expression, `for:` duration, severity label and annotations.
- Alertmanager route and receiver tree: maps the root `route` and nested child `routes` alongside `receivers` with webhook and auth secrets masked.
- Static checks: flags alerts missing `for:` or `severity`, `insecure_skip_verify: true`, plaintext `basic_auth` passwords or `bearer_token` values, duplicate `job_name` entries and routes pointing to unknown receivers.

## The Pro tools, with 1 free try

Pro adds the audit, diff and export steps: generate a Markdown alert and scrape config audit for one file or a monitoring folder, compare two Prometheus or Alertmanager YAML files in Markdown with secrets masked, or export a Markdown alert runbook (with Mermaid route tree) and CSV scrape and rule inventory locally. Your first try of each Pro tool is free. Zovo Pro is USD 19 once, and the team licence is USD 59.

## Why not plain text

Reading a 400-line `prometheus.yml` or `alertmanager.yml` as raw YAML makes it easy to miss that two scrape jobs share the same `job_name`, that an alert fires immediately with no `for:` window, or that `insecure_skip_verify: true` sits inside a TLS block. A local viewer puts jobs, rules, routes and findings on one screen.

## More tools by Zovo

See full docs and install options at [vscode.zovo.one/extensions/zovo-prometheus-viewer/](https://vscode.zovo.one/extensions/zovo-prometheus-viewer/), browse all Zovo VS Code extensions at [vscode.zovo.one](https://vscode.zovo.one/), or explore [Zovo Pro](https://vscode.zovo.one/pro/).
