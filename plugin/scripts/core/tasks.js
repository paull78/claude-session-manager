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

module.exports = { parseTaskFile, COUNTED_SECTIONS, CHECKBOX_RE };
