// plugin/scripts/core/frontmatter.js
'use strict';

// Coerce a scalar string value from the frontmatter into JS.
function coerce(raw) {
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  return raw;
}

function parseFrontmatter(text) {
  if (!text.startsWith('---\n')) return { data: {}, body: text };
  const end = text.indexOf('\n---\n', 4);
  if (end === -1) return { data: {}, body: text };
  const block = text.slice(4, end);
  const rawBody = text.slice(end + 5); // skip "\n---\n"
  const body = rawBody.startsWith('\n') ? rawBody.slice(1) : rawBody;
  const data = {};
  for (const line of block.split('\n')) {
    if (!line.trim()) continue;
    // Split on the FIRST colon only — values may contain colons (e.g. `feat: add x`).
    const idx = line.indexOf(':');
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim();
    const val = line.slice(idx + 1).trim();
    data[key] = coerce(val);
  }
  return { data, body };
}

function serializeFrontmatter(data) {
  const lines = ['---'];
  for (const [key, val] of Object.entries(data)) {
    if (val === undefined || val === null) continue;
    lines.push(`${key}: ${val}`);
  }
  lines.push('---');
  return lines.join('\n');
}

module.exports = { parseFrontmatter, serializeFrontmatter };
