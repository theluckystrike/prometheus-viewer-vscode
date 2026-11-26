'use strict';
// View model for Prometheus & Alertmanager View: pagination, search/filter, jobs, rules, routes and findings.

class PrometheusViewModel {
  constructor(parsed, name, fileSize) {
    this.parsed = parsed;
    this.name = name;
    this.fileSize = fileSize;
    this.filter = { text: '', status: '' };
    this.filtered = parsed.rows.slice();
  }

  summary() {
    const p = this.parsed;
    const s = p.stats;
    return {
      name: this.name,
      fileKind: p.fileKind,
      fileSize: this.fileSize,
      totalLines: p.totalLines,
      rowCount: s.rowCount,
      scrapeJobCount: s.scrapeJobCount,
      alertRuleCount: s.alertRuleCount,
      recordRuleCount: s.recordRuleCount,
      routeCount: s.routeCount,
      receiverCount: s.receiverCount,
      errorCount: s.errorCount,
      warningCount: s.warningCount,
      scrapeJobs: p.scrapeJobs,
      receiversList: p.receiversList,
      findings: p.findings,
    };
  }

  totalCount() {
    return this.parsed.rows.length;
  }

  count() {
    return this.filtered.length;
  }

  setFilter(f) {
    const text = f && typeof f.text === 'string' ? f.text.trim().toLowerCase() : '';
    const status = f && typeof f.status === 'string' ? f.status.trim() : '';
    this.filter = { text, status };
    this.filtered = this.parsed.rows.filter((r) => {
      if (status === 'error' && r.status !== 'error') return false;
      if (status === 'warning' && r.status !== 'warning') return false;
      if (status === 'ok' && r.status !== 'ok') return false;
      if (status === 'scrape_job' && r.kind !== 'scrape_job') return false;
      if (status === 'alert_rule' && r.kind !== 'alert_rule' && r.kind !== 'record_rule') return false;
      if (status === 'route' && r.kind !== 'route' && r.kind !== 'receiver') return false;
      if (text) {
        const hay = `${r.kind} ${r.name} ${r.group} ${r.detailText}`.toLowerCase();
        if (!hay.includes(text)) return false;
      }
      return true;
    });
    return this.filtered.length;
  }

  rows(from, limit) {
    const start = Math.max(0, Number(from) || 0);
    const n = Math.max(1, Math.min(500, Number(limit) || 100));
    return this.filtered.slice(start, start + n).map((r) => ({
      index: r.index,
      line: r.line,
      kind: r.kind,
      name: r.name,
      group: r.group,
      detailText: r.detailText,
      targetCount: r.targetCount,
      depth: r.depth,
      errorCount: r.errorCount,
      warningCount: r.warningCount,
      status: r.status,
    }));
  }

  detail(index) {
    const r = this.parsed.rows.find((x) => x.index === index) || this.parsed.rows[0] || null;
    if (!r) return null;
    return {
      index: r.index,
      line: r.line,
      kind: r.kind,
      name: r.name.trim(),
      group: r.group,
      detailText: r.detailText,
      targetCount: r.targetCount,
      depth: r.depth,
      status: r.status,
      findings: r.findings,
      attrs: r.attrs,
    };
  }
}

module.exports = { PrometheusViewModel };
