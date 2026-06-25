// plugin/scripts/core/session-log.js
'use strict';

function nextSessionNumber(existingLog) {
  let max = 0;
  for (const m of (existingLog || '').matchAll(/^## Session (\d+) /gm)) {
    const n = Number(m[1]);
    if (n > max) max = n;
  }
  return max + 1;
}

function listBlock(name, list) {
  if (!list || !list.length) return '';
  return `\n<${name}>\n${list.map((x) => `- ${x}`).join('\n')}\n</${name}>\n`;
}

function appendSessionEntry(existingLog, entry) {
  const n = nextSessionNumber(existingLog);
  let block = `## Session ${n} — ${entry.date}\n`;
  if (entry.context) block += `\n<context>\n${entry.context}\n</context>\n`;
  block += listBlock('decisions', entry.decisions);
  block += listBlock('blockers', entry.blockers);
  block += listBlock('notes', entry.notes);
  block += '\n---\n';
  const prefix = existingLog && !existingLog.endsWith('\n') ? existingLog + '\n' : existingLog || '';
  return prefix + block;
}

module.exports = { nextSessionNumber, appendSessionEntry };
