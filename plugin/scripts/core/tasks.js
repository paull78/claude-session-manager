// plugin/scripts/core/tasks.js
'use strict';

const COUNTED_SECTIONS = ['Acceptance Criteria', 'Steps'];
const HEADING_RE = /^##\s+(.*\S)\s*$/;
const CHECKBOX_RE = /^- \[([ xX])\]\s+(.*\S)\s*$/;

function parseTaskFile(content, countedSections = COUNTED_SECTIONS) {
  const counted = new Set(countedSections.map((s) => s.toLowerCase()));
  const lines = content.split('\n');
  const items = [];
  let currentSection = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const heading = line.match(HEADING_RE);
    if (heading) {
      currentSection = heading[1];
      continue;
    }
    if (!currentSection || !counted.has(currentSection.toLowerCase())) continue;
    const box = line.match(CHECKBOX_RE);
    if (!box) continue;
    items.push({
      section: currentSection,
      text: box[2],
      done: box[1] !== ' ',
      line: i + 1, // 1-based line number
    });
  }
  const done = items.filter((it) => it.done).length;
  return { items, done, total: items.length };
}

function setTaskInContent(content, index, done) {
  const { items } = parseTaskFile(content);
  if (index < 0 || index >= items.length) {
    throw new RangeError(`task index ${index} out of range (0..${items.length - 1})`);
  }
  const lines = content.split('\n');
  const target = items[index].line - 1; // convert 1-based to 0-based array index
  const marker = done ? 'x' : ' ';
  lines[target] = lines[target].replace(CHECKBOX_RE, (_m, _box, text) => `- [${marker}] ${text}`);
  return lines.join('\n');
}

module.exports = { parseTaskFile, setTaskInContent, COUNTED_SECTIONS, CHECKBOX_RE };
