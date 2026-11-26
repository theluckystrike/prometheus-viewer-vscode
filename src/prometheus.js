'use strict';
// Offline Prometheus, Alertmanager and Rules YAML parser + static analyzer + report builders.
// Pure JavaScript, zero dependencies, zero network or server calls.

const SECRET_KEYS = new Set([
  'password',
  'bearer_token',
  'api_key',
  'webhook_url',
  'auth_password',
  'smtp_auth_password',
  'routing_key',
  'service_key',
  'oauth2_client_secret',
  'client_secret',
  'bot_token',
  'token',
  'secret',
]);

function isEnvRef(v) {
  const s = String(v || '').trim();
  return /^\$\{?[A-Za-z_][A-Za-z0-9_]*\}?$/.test(s) || /^<.*>$/.test(s) || s === '' || s === 'null' || s === '~';
}

function stripQuotes(s) {
  const t = String(s || '').trim();
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) {
    return t.slice(1, -1);
  }
  return t;
}

function stripInlineComment(line) {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle && line[i - 1] !== '\\') inDouble = !inDouble;
    else if (ch === '#' && !inSingle && !inDouble && (i === 0 || /\s/.test(line[i - 1]))) {
      return line.slice(0, i);
    }
  }
  return line;
}

function parseInlineList(raw) {
  const inner = raw.slice(1, -1).trim();
  if (!inner) return [];
  const out = [];
  let cur = '';
  let inS = false;
  let inD = false;
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i];
    if (ch === "'" && !inD) inS = !inS;
    else if (ch === '"' && !inS) inD = !inD;
    if (ch === ',' && !inS && !inD) {
      out.push(parseScalar(cur));
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim() !== '') out.push(parseScalar(cur));
  return out;
}

function parseInlineMap(raw) {
  const inner = raw.slice(1, -1).trim();
  const obj = {};
  if (!inner) return obj;
  const parts = [];
  let cur = '';
  let inS = false;
  let inD = false;
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i];
    if (ch === "'" && !inD) inS = !inS;
    else if (ch === '"' && !inS) inD = !inD;
    if (ch === ',' && !inS && !inD) {
      parts.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) parts.push(cur);
  for (const p of parts) {
    const idx = p.indexOf(':');
    if (idx > 0) {
      obj[stripQuotes(p.slice(0, idx))] = parseScalar(p.slice(idx + 1));
    }
  }
  return obj;
}

function parseScalar(raw) {
  const t = String(raw || '').trim();
  if (t === '' || t === 'null' || t === '~') return '';
  if (t === 'true') return true;
  if (t === 'false') return false;
  if (t.startsWith('[') && t.endsWith(']')) return parseInlineList(t);
  if (t.startsWith('{') && t.endsWith('}')) return parseInlineMap(t);
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) return t.slice(1, -1);
  if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t);
  return t;
}

// Lightweight indentation-based YAML parser that preserves line numbers in a parallel metadata map.
function parseYamlWithLines(text) {
  const rawLines = String(text || '').replace(/\r\n/g, '\n').split('\n');
  const tokens = [];
  for (let i = 0; i < rawLines.length; i += 1) {
    const cleaned = stripInlineComment(rawLines[i]).replace(/\s+$/, '');
    if (!cleaned.trim() || cleaned.trim() === '---' || cleaned.trim() === '...') continue;
    const indent = cleaned.match(/^ */)[0].length;
    tokens.push({ line: i + 1, indent, text: cleaned.slice(indent) });
  }

  let pos = 0;
  function parseBlock(minIndent) {
    if (pos >= tokens.length || tokens[pos].indent < minIndent) return {};
    if (tokens[pos].text.startsWith('- ') || tokens[pos].text === '-') {
      return parseList(tokens[pos].indent);
    }
    return parseMap(tokens[pos].indent);
  }

  function parseList(listIndent) {
    const arr = [];
    while (pos < tokens.length && tokens[pos].indent === listIndent && (tokens[pos].text.startsWith('- ') || tokens[pos].text === '-')) {
      const tok = tokens[pos];
      const rest = tok.text === '-' ? '' : tok.text.slice(2).trim();
      pos += 1;
      if (!rest) {
        if (pos < tokens.length && tokens[pos].indent > listIndent) {
          const item = parseBlock(tokens[pos].indent);
          if (item && typeof item === 'object' && !Array.isArray(item)) item.__line = tok.line;
          arr.push(item);
        } else {
          arr.push('');
        }
        continue;
      }
      const colonIdx = findKeyColon(rest);
      if (colonIdx > 0) {
        const key = stripQuotes(rest.slice(0, colonIdx));
        const valRaw = rest.slice(colonIdx + 1).trim();
        const item = { __line: tok.line, __lines: { [key]: tok.line } };
        if (valRaw === '|' || valRaw === '>' || valRaw === '|-' || valRaw === '>-') {
          item[key] = consumeMultiline(listIndent + 2);
        } else if (valRaw !== '') {
          item[key] = parseScalar(valRaw);
        } else if (pos < tokens.length && tokens[pos].indent > listIndent) {
          item[key] = parseBlock(tokens[pos].indent);
        } else {
          item[key] = '';
        }
        if (pos < tokens.length && tokens[pos].indent > listIndent) {
          const more = parseMap(tokens[pos].indent);
          if (more && typeof more === 'object' && !Array.isArray(more)) {
            const moreLines = more.__lines || {};
            delete more.__lines;
            delete more.__line;
            Object.assign(item, more);
            Object.assign(item.__lines, moreLines);
          }
        }
        arr.push(item);
      } else {
        arr.push(parseScalar(rest));
      }
    }
    return arr;
  }

  function consumeMultiline(minIndent) {
    const lines = [];
    if (pos >= tokens.length) return '';
    const blockIndent = tokens[pos].indent;
    if (blockIndent < minIndent) return '';
    while (pos < tokens.length && tokens[pos].indent >= blockIndent) {
      lines.push(tokens[pos].text);
      pos += 1;
    }
    return lines.join('\n');
  }

  function findKeyColon(str) {
    let inS = false;
    let inD = false;
    for (let i = 0; i < str.length; i += 1) {
      const ch = str[i];
      if (ch === "'" && !inD) inS = !inS;
      else if (ch === '"' && !inS) inD = !inD;
      else if (ch === ':' && !inS && !inD && (i === str.length - 1 || /\s/.test(str[i + 1]))) {
        return i;
      }
    }
    return -1;
  }

  function parseMap(mapIndent) {
    const obj = { __lines: {} };
    if (pos < tokens.length) obj.__line = tokens[pos].line;
    while (pos < tokens.length && tokens[pos].indent === mapIndent) {
      const tok = tokens[pos];
      if (tok.text.startsWith('- ') || tok.text === '-') break;
      const colonIdx = findKeyColon(tok.text);
      if (colonIdx <= 0) { pos += 1; continue; }
      const key = stripQuotes(tok.text.slice(0, colonIdx));
      const valRaw = tok.text.slice(colonIdx + 1).trim();
      obj.__lines[key] = tok.line;
      pos += 1;
      if (valRaw === '|' || valRaw === '>' || valRaw === '|-' || valRaw === '>-') {
        obj[key] = consumeMultiline(mapIndent + 1);
      } else if (valRaw !== '') {
        obj[key] = parseScalar(valRaw);
      } else if (pos < tokens.length && tokens[pos].indent > mapIndent) {
        obj[key] = parseBlock(tokens[pos].indent);
      } else if (pos < tokens.length && tokens[pos].indent === mapIndent && (tokens[pos].text.startsWith('- ') || tokens[pos].text === '-')) {
        obj[key] = parseList(mapIndent);
      } else {
        obj[key] = '';
      }
    }
    return obj;
  }

  const root = tokens.length ? parseBlock(tokens[0].indent) : {};
  return { root, totalLines: rawLines.length, rawLines };
}

function detectFileKind(fileName, root) {
  const base = String(fileName || '').toLowerCase();
  if (root && typeof root === 'object' && !Array.isArray(root)) {
    if (root.route || root.receivers || root.inhibit_rules) return 'alertmanager';
    if (Array.isArray(root.groups)) return 'rules';
    if (Array.isArray(root.scrape_configs) || root.alerting || root.remote_write) return 'prometheus';
  }
  if (/alertmanager/.test(base)) return 'alertmanager';
  if (/\.(rules|alerts)\.ya?ml$/.test(base)) return 'rules';
  return 'prometheus';
}

function maskValue(key, val) {
  const k = String(key || '').toLowerCase();
  if (SECRET_KEYS.has(k) || /password|secret|token|api_key|webhook_url/i.test(k)) {
    if (val && !isEnvRef(val)) return '***REDACTED***';
  }
  return typeof val === 'object' && val !== null ? JSON.stringify(val) : String(val == null ? '' : val);
}

function flattenAttrs(obj, prefix = '', out = []) {
  if (!obj || typeof obj !== 'object') return out;
  const lines = obj.__lines || {};
  for (const [k, v] of Object.entries(obj)) {
    if (k === '__line' || k === '__lines') continue;
    const keyPath = prefix ? `${prefix}.${k}` : k;
    const line = lines[k] || obj.__line || 1;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      flattenAttrs(v, keyPath, out);
    } else if (Array.isArray(v)) {
      const simple = v.every((x) => typeof x !== 'object' || x === null);
      if (simple) {
        out.push({ line, key: keyPath, value: v.join(', ') });
      } else {
        out.push({ line, key: keyPath, value: `${v.length} item(s)` });
      }
    } else {
      out.push({ line, key: keyPath, value: maskValue(k, v) });
    }
  }
  return out;
}

function scanObjectForSecretsAndTls(obj, section, findings, rowFindings) {
  if (!obj || typeof obj !== 'object') return;
  if (Array.isArray(obj)) {
    for (const item of obj) scanObjectForSecretsAndTls(item, section, findings, rowFindings);
    return;
  }
  const lines = obj.__lines || {};
  for (const [k, v] of Object.entries(obj)) {
    if (k === '__line' || k === '__lines') continue;
    const line = lines[k] || obj.__line || 1;
    const lk = k.toLowerCase();
    if (lk === 'insecure_skip_verify' && (v === true || String(v).toLowerCase() === 'true')) {
      const f = {
        severity: 'error',
        category: 'TLS Security',
        rule: 'insecure-tls-skip-verify',
        line,
        section,
        message: `${section} sets insecure_skip_verify: true, disabling TLS certificate verification.`,
      };
      findings.push(f);
      if (rowFindings) rowFindings.push(f);
    }
    if ((SECRET_KEYS.has(lk) || (lk === 'password' && section)) && typeof v === 'string' && v.trim() && !isEnvRef(v)) {
      const f = {
        severity: 'error',
        category: 'Secrets',
        rule: 'plaintext-secret',
        line,
        section,
        message: `${section} contains a plaintext ${k} value. Use *_file or secret injection instead.`,
      };
      findings.push(f);
      if (rowFindings) rowFindings.push(f);
    }
    if (v && typeof v === 'object') {
      scanObjectForSecretsAndTls(v, section, findings, rowFindings);
    }
  }
}

function parsePrometheus(input, fileName = 'prometheus.yml') {
  const text = Buffer.isBuffer(input) ? input.toString('utf8') : String(input || '');
  const { root, totalLines } = parseYamlWithLines(text);
  const fileKind = detectFileKind(fileName, root);

  const rows = [];
  const findings = [];
  const scrapeJobs = [];
  const rulesList = [];
  const routesList = [];
  const receiversList = [];

  const addRow = (row) => {
    row.index = rows.length + 1;
    row.errorCount = row.findings.filter((f) => f.severity === 'error').length;
    row.warningCount = row.findings.filter((f) => f.severity === 'warning').length;
    row.status = row.errorCount > 0 ? 'error' : (row.warningCount > 0 ? 'warning' : 'ok');
    rows.push(row);
  };

  // Global section scan
  if (root && root.global && typeof root.global === 'object') {
    const gf = [];
    scanObjectForSecretsAndTls(root.global, 'global', findings, gf);
    addRow({
      line: root.global.__line || (root.__lines && root.__lines.global) || 1,
      kind: 'global',
      name: 'global',
      group: 'global',
      detailText: `scrape_interval=${root.global.scrape_interval || 'default'} evaluation_interval=${root.global.evaluation_interval || 'default'}`,
      targetCount: 0,
      depth: 0,
      findings: gf,
      attrs: flattenAttrs(root.global),
    });
  }

  // 1. Prometheus scrape_configs
  const seenJobs = new Map();
  if (root && Array.isArray(root.scrape_configs)) {
    for (const job of root.scrape_configs) {
      if (!job || typeof job !== 'object') continue;
      const name = String(job.job_name || '(unnamed)');
      const line = job.__line || 1;
      const jf = [];

      if (seenJobs.has(name)) {
        const f = {
          severity: 'error',
          category: 'Scrape Config',
          rule: 'duplicate-job-name',
          line,
          section: `job:${name}`,
          message: `Duplicate scrape job_name "${name}" (first defined at line ${seenJobs.get(name)}).`,
        };
        findings.push(f);
        jf.push(f);
      } else {
        seenJobs.set(name, line);
      }

      scanObjectForSecretsAndTls(job, `job:${name}`, findings, jf);

      const targets = [];
      if (Array.isArray(job.static_configs)) {
        for (const sc of job.static_configs) {
          if (sc && Array.isArray(sc.targets)) {
            for (const t of sc.targets) targets.push(String(t));
          }
        }
      }
      const scheme = String(job.scheme || 'http');
      const metricsPath = String(job.metrics_path || '/metrics');
      const interval = String(job.scrape_interval || (root.global && root.global.scrape_interval) || '1m');
      const relabelCount = (Array.isArray(job.relabel_configs) ? job.relabel_configs.length : 0)
        + (Array.isArray(job.metric_relabel_configs) ? job.metric_relabel_configs.length : 0);

      const jobRec = {
        line,
        name,
        scheme,
        metricsPath,
        interval,
        targets,
        relabelCount,
        status: jf.some((x) => x.severity === 'error') ? 'error' : (jf.length ? 'warning' : 'ok'),
      };
      scrapeJobs.push(jobRec);

      addRow({
        line,
        kind: 'scrape_job',
        name,
        group: `${scheme}://${metricsPath}`,
        detailText: `${targets.length} target(s) · ${interval}${relabelCount ? ` · ${relabelCount} relabel` : ''}`,
        targetCount: targets.length,
        depth: 0,
        findings: jf,
        attrs: flattenAttrs(job),
      });
    }
  }

  // 2. Prometheus alerting & remote_write
  if (root && Array.isArray(root.remote_write)) {
    root.remote_write.forEach((rw, idx) => {
      if (!rw || typeof rw !== 'object') return;
      const name = String(rw.name || rw.url || `remote_write[${idx}]`);
      const rf = [];
      scanObjectForSecretsAndTls(rw, `remote_write:${name}`, findings, rf);
      addRow({
        line: rw.__line || 1,
        kind: 'remote_write',
        name,
        group: 'remote_write',
        detailText: String(rw.url || '(no url)'),
        targetCount: 1,
        depth: 0,
        findings: rf,
        attrs: flattenAttrs(rw),
      });
    });
  }

  // 3. Alert & recording rules (groups)
  if (root && Array.isArray(root.groups)) {
    for (const grp of root.groups) {
      if (!grp || typeof grp !== 'object') continue;
      const gName = String(grp.name || '(unnamed group)');
      const rules = Array.isArray(grp.rules) ? grp.rules : [];
      for (const rule of rules) {
        if (!rule || typeof rule !== 'object') continue;
        const isAlert = Boolean(rule.alert);
        const rName = String(rule.alert || rule.record || '(unnamed rule)');
        const line = rule.__line || 1;
        const rf = [];
        const labels = (rule.labels && typeof rule.labels === 'object') ? rule.labels : {};
        const annotations = (rule.annotations && typeof rule.annotations === 'object') ? rule.annotations : {};
        const forDur = rule.for ? String(rule.for) : '';
        const severity = labels.severity ? String(labels.severity) : '';

        if (isAlert) {
          if (!forDur) {
            const f = {
              severity: 'warning',
              category: 'Alert Quality',
              rule: 'missing-for-duration',
              line,
              section: `alert:${rName}`,
              message: `Alert "${rName}" has no "for:" duration and may fire on transient spikes.`,
            };
            findings.push(f);
            rf.push(f);
          }
          if (!severity) {
            const f = {
              severity: 'warning',
              category: 'Alert Quality',
              rule: 'missing-severity-label',
              line,
              section: `alert:${rName}`,
              message: `Alert "${rName}" is missing a "severity" label for Alertmanager routing.`,
            };
            findings.push(f);
            rf.push(f);
          }
          if (!annotations.runbook_url && !annotations.summary) {
            const f = {
              severity: 'warning',
              category: 'Alert Quality',
              rule: 'missing-runbook-annotation',
              line,
              section: `alert:${rName}`,
              message: `Alert "${rName}" has neither "summary" nor "runbook_url" annotation.`,
            };
            findings.push(f);
            rf.push(f);
          }
        }

        const ruleRec = {
          line,
          kind: isAlert ? 'alert_rule' : 'record_rule',
          group: gName,
          name: rName,
          expr: String(rule.expr || '').replace(/\s+/g, ' ').trim(),
          forDuration: forDur || '-',
          severity: severity || '-',
          status: rf.some((x) => x.severity === 'error') ? 'error' : (rf.length ? 'warning' : 'ok'),
        };
        rulesList.push(ruleRec);

        addRow({
          line,
          kind: ruleRec.kind,
          name: rName,
          group: gName,
          detailText: `${isAlert ? `for:${forDur || 'none'} · sev:${severity || 'none'}` : 'recording'} · ${ruleRec.expr.slice(0, 60)}`,
          targetCount: Object.keys(labels).filter((k) => !k.startsWith('__')).length,
          depth: 0,
          findings: rf,
          attrs: flattenAttrs(rule),
        });
      }
    }
  }

  // 4. Alertmanager receivers
  const receiverNames = new Set();
  if (root && Array.isArray(root.receivers)) {
    for (const rec of root.receivers) {
      if (!rec || typeof rec !== 'object') continue;
      const name = String(rec.name || '(unnamed)');
      const line = rec.__line || 1;
      receiverNames.add(name);
      const rf = [];
      scanObjectForSecretsAndTls(rec, `receiver:${name}`, findings, rf);
      const channels = Object.keys(rec).filter((k) => k.endsWith('_configs'));
      const recObj = {
        line,
        name,
        channels: channels.length ? channels.map((c) => c.replace(/_configs$/, '')).join(', ') : 'none',
        status: rf.some((x) => x.severity === 'error') ? 'error' : (rf.length ? 'warning' : 'ok'),
      };
      receiversList.push(recObj);

      addRow({
        line,
        kind: 'receiver',
        name,
        group: 'receivers',
        detailText: `channels: ${recObj.channels}`,
        targetCount: channels.length,
        depth: 0,
        findings: rf,
        attrs: flattenAttrs(rec),
      });
    }
  }

  // 5. Alertmanager routing tree
  function walkRoute(node, depth, parentLabel) {
    if (!node || typeof node !== 'object') return;
    const line = node.__line || 1;
    const receiver = String(node.receiver || '(inherited)');
    const matchers = [];
    if (Array.isArray(node.matchers)) {
      for (const m of node.matchers) matchers.push(String(m));
    }
    if (node.match && typeof node.match === 'object') {
      for (const [k, v] of Object.entries(node.match)) {
        if (!k.startsWith('__')) matchers.push(`${k}=${v}`);
      }
    }
    if (node.match_re && typeof node.match_re === 'object') {
      for (const [k, v] of Object.entries(node.match_re)) {
        if (!k.startsWith('__')) matchers.push(`${k}=~${v}`);
      }
    }
    const label = depth === 0 ? 'root' : (matchers.join(', ') || `child@${line}`);
    const rf = [];
    if (node.receiver && receiverNames.size > 0 && !receiverNames.has(node.receiver)) {
      const f = {
        severity: 'error',
        category: 'Alertmanager Routing',
        rule: 'unknown-receiver',
        line,
        section: `route:${label}`,
        message: `Route "${label}" references unknown receiver "${node.receiver}".`,
      };
      findings.push(f);
      rf.push(f);
    }

    const routeRec = {
      line,
      depth,
      label,
      parent: parentLabel,
      receiver,
      matchers: matchers.join(', ') || '(default)',
      continueRoute: Boolean(node.continue),
      status: rf.some((x) => x.severity === 'error') ? 'error' : (rf.length ? 'warning' : 'ok'),
    };
    routesList.push(routeRec);

    addRow({
      line,
      kind: 'route',
      name: `${'  '.repeat(depth)}${label}`,
      group: `-> ${receiver}`,
      detailText: `${routeRec.matchers}${routeRec.continueRoute ? ' · continue:true' : ''}`,
      targetCount: Array.isArray(node.routes) ? node.routes.length : 0,
      depth,
      findings: rf,
      attrs: flattenAttrs(node),
    });

    if (Array.isArray(node.routes)) {
      for (const child of node.routes) walkRoute(child, depth + 1, label);
    }
  }

  if (root && root.route && typeof root.route === 'object') {
    walkRoute(root.route, 0, '');
  }

  const errorCount = findings.filter((f) => f.severity === 'error').length;
  const warningCount = findings.filter((f) => f.severity === 'warning').length;

  return {
    fileName,
    fileKind,
    totalLines,
    rows,
    scrapeJobs,
    rulesList,
    routesList,
    receiversList,
    findings,
    stats: {
      rowCount: rows.length,
      scrapeJobCount: scrapeJobs.length,
      alertRuleCount: rulesList.filter((r) => r.kind === 'alert_rule').length,
      recordRuleCount: rulesList.filter((r) => r.kind === 'record_rule').length,
      routeCount: routesList.length,
      receiverCount: receiversList.length,
      errorCount,
      warningCount,
    },
  };
}

function buildMermaidRoutes(parsed) {
  const lines = ['flowchart TD'];
  if (parsed.routesList.length) {
    const idOf = (s, i) => `R${i}_${String(s).replace(/[^a-zA-Z0-9]/g, '_').slice(0, 20)}`;
    const nodeIds = new Map();
    parsed.routesList.forEach((rt, idx) => {
      const nid = idOf(rt.label, idx);
      nodeIds.set(rt.label, nid);
      lines.push(`  ${nid}["${rt.label.replace(/"/g, "'")} -> ${rt.receiver.replace(/"/g, "'")}"]`);
      if (rt.parent && nodeIds.has(rt.parent)) {
        lines.push(`  ${nodeIds.get(rt.parent)} --> ${nid}`);
      }
    });
  } else if (parsed.scrapeJobs.length) {
    lines.push('  PROM["Prometheus Server"]');
    parsed.scrapeJobs.forEach((j, idx) => {
      const jid = `J${idx}_${j.name.replace(/[^a-zA-Z0-9]/g, '_').slice(0, 24)}`;
      lines.push(`  ${jid}["${j.name.replace(/"/g, "'")} (${j.targets.length} targets)"]`);
      lines.push(`  PROM --> ${jid}`);
    });
  } else {
    lines.push('  EMPTY["No routes or scrape jobs found"]');
  }
  return lines.join('\n');
}

function buildAuditMarkdown(entries) {
  const out = ['# Prometheus & Alertmanager Observability Audit', ''];
  let totalErrors = 0;
  let totalWarnings = 0;
  for (const e of entries) {
    totalErrors += e.parsed.stats.errorCount;
    totalWarnings += e.parsed.stats.warningCount;
  }
  out.push(`- **Files audited:** ${entries.length}`);
  out.push(`- **Errors:** ${totalErrors}`);
  out.push(`- **Warnings:** ${totalWarnings}`);
  out.push('');
  for (const { fileName, parsed } of entries) {
    const s = parsed.stats;
    out.push(`## ${fileName} (${parsed.fileKind})`);
    out.push(`Scrape jobs: ${s.scrapeJobCount} | Alert rules: ${s.alertRuleCount} | Recording rules: ${s.recordRuleCount} | Routes: ${s.routeCount} | Receivers: ${s.receiverCount}`);
    out.push('');
    if (parsed.findings.length === 0) {
      out.push('All static observability and security checks passed.');
    } else {
      out.push('| Severity | Rule | Line | Scope | Finding |');
      out.push('|---|---|---:|---|---|');
      for (const f of parsed.findings) {
        out.push(`| ${f.severity.toUpperCase()} | \`${f.rule}\` | ${f.line} | \`${f.section}\` | ${f.message.replace(/\|/g, '\\|')} |`);
      }
    }
    out.push('');
  }
  return out.join('\n');
}

function buildDiffMarkdown(leftName, leftParsed, rightName, rightParsed) {
  const out = ['# Prometheus & Alertmanager Config Comparison', ''];
  out.push(`Comparing **${leftName}** (baseline) vs **${rightName}** (target). Secret values are masked.`);
  out.push('');
  const mapRows = (p) => {
    const m = new Map();
    for (const r of p.rows) {
      m.set(`${r.kind}:${r.name.trim()}`, r);
    }
    return m;
  };
  const lMap = mapRows(leftParsed);
  const rMap = mapRows(rightParsed);
  const keys = Array.from(new Set([...lMap.keys(), ...rMap.keys()])).sort();
  out.push('| Status | Entry | Baseline | Target |');
  out.push('|---|---|---|---|');
  let changes = 0;
  for (const k of keys) {
    const l = lMap.get(k);
    const r = rMap.get(k);
    if (!l && r) {
      changes += 1;
      out.push(`| ADDED | \`${k}\` | - | ${r.detailText.replace(/\|/g, '\\|')} |`);
    } else if (l && !r) {
      changes += 1;
      out.push(`| REMOVED | \`${k}\` | ${l.detailText.replace(/\|/g, '\\|')} | - |`);
    } else if (l.detailText !== r.detailText || l.status !== r.status) {
      changes += 1;
      out.push(`| CHANGED | \`${k}\` | ${l.detailText.replace(/\|/g, '\\|')} (${l.status}) | ${r.detailText.replace(/\|/g, '\\|')} (${r.status}) |`);
    }
  }
  if (changes === 0) {
    out.push('| UNCHANGED | (all entries match) | - | - |');
  }
  out.push('');
  return out.join('\n');
}

function csvCell(v) {
  const s = String(v == null ? '' : v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function buildInventoryCsv(parsed) {
  const header = 'kind,line,name,group,details,targets_or_labels,status';
  const body = parsed.rows.map((r) => [
    r.kind,
    r.line,
    r.name.trim(),
    r.group,
    r.detailText,
    r.targetCount,
    r.status,
  ].map(csvCell).join(','));
  return [header, ...body].join('\n') + '\n';
}

function buildRuleBookMarkdown(parsed, fileName) {
  const out = [`# Alert Runbook & Scrape Inventory: ${fileName}`, ''];
  out.push(`- **Type:** ${parsed.fileKind}`);
  out.push(`- **Scrape Jobs:** ${parsed.stats.scrapeJobCount}`);
  out.push(`- **Alert Rules:** ${parsed.stats.alertRuleCount}`);
  out.push(`- **Recording Rules:** ${parsed.stats.recordRuleCount}`);
  out.push(`- **Routes:** ${parsed.stats.routeCount} | **Receivers:** ${parsed.stats.receiverCount}`);
  out.push('');
  out.push('## Topology');
  out.push('```mermaid');
  out.push(buildMermaidRoutes(parsed));
  out.push('```');
  out.push('');
  if (parsed.scrapeJobs.length) {
    out.push('## Scrape Jobs');
    out.push('| Line | Job Name | Scheme | Metrics Path | Interval | Targets | Status |');
    out.push('|---:|---|---|---|---|---:|---|');
    for (const j of parsed.scrapeJobs) {
      out.push(`| ${j.line} | \`${j.name}\` | ${j.scheme} | \`${j.metricsPath}\` | ${j.interval} | ${j.targets.length} | ${j.status.toUpperCase()} |`);
    }
    out.push('');
  }
  if (parsed.rulesList.length) {
    out.push('## Alert & Recording Rules');
    out.push('| Line | Kind | Group | Name | For | Severity | Status |');
    out.push('|---:|---|---|---|---|---|---|');
    for (const r of parsed.rulesList) {
      out.push(`| ${r.line} | ${r.kind} | \`${r.group}\` | \`${r.name}\` | ${r.forDuration} | ${r.severity} | ${r.status.toUpperCase()} |`);
    }
    out.push('');
  }
  if (parsed.findings.length) {
    out.push('## Static Findings');
    for (const f of parsed.findings) {
      out.push(`- **[${f.severity.toUpperCase()}] ${f.rule}** (line ${f.line}, \`${f.section}\`): ${f.message}`);
    }
    out.push('');
  }
  return out.join('\n');
}

module.exports = {
  parsePrometheus,
  buildMermaidRoutes,
  buildAuditMarkdown,
  buildDiffMarkdown,
  buildInventoryCsv,
  buildRuleBookMarkdown,
};
