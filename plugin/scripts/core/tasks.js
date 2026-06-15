// plugin/scripts/core/tasks.js
'use strict';

const fs = require('node:fs');
const path = require('node:path');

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

const TASK_FILE_RE = /^task-.*\.md$/;

function parseTasksDir(dir) {
  let names;
  try {
    names = fs.readdirSync(dir);
  } catch {
    return { files: [], done: 0, total: 0 };
  }
  const taskNames = names.filter((n) => TASK_FILE_RE.test(n)).sort();
  const files = [];
  let done = 0;
  let total = 0;
  for (const name of taskNames) {
    let content;
    try {
      content = fs.readFileSync(path.join(dir, name), 'utf8');
    } catch {
      continue;
    }
    const parsed = parseTaskFile(content);
    files.push({ file: name, items: parsed.items, done: parsed.done, total: parsed.total });
    done += parsed.done;
    total += parsed.total;
  }
  return { files, done, total };
}

module.exports = { parseTaskFile, setTaskInContent, parseTasksDir, COUNTED_SECTIONS, CHECKBOX_RE, TASK_FILE_RE };
