// plugin/scripts/core/atomic.js
'use strict';

const fs = require('node:fs');

function writeFileAtomic(filePath, content) {
  const tmp = `${filePath}.tmp`;
  fs.writeFileSync(tmp, content, 'utf8');
  fs.renameSync(tmp, filePath);
}

module.exports = { writeFileAtomic };
