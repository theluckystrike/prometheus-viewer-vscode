'use strict';
module.exports = {
  prefix: 'zovoProm',
  triesKey: 'zovoProm.proTrial',
  slot: '#protools',
  tools: [
    { id: 'auditObservability', title: 'Audit Prometheus and Alertmanager config', command: 'zovoProm.auditObservability' },
    { id: 'diffConfigs', title: 'Compare two Prometheus or Alertmanager YAML files', command: 'zovoProm.diffConfigs' },
    { id: 'exportRuleBook', title: 'Export alert runbook and scrape inventory', command: 'zovoProm.exportRuleBook' },
  ],
};
