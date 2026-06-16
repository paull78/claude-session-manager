// plugin/scripts/core/index.js
'use strict';

module.exports = {
  ...require('./tasks'),
  ...require('./checkpoint'),
  ...require('./session-log'),
  ...require('./resume'),
  ...require('./atomic'),
  ...require('./frontmatter'),
  ...require('./slug'),
  ...require('./workingcopy'),
  ...require('./gitignore'),
  ...require('./mirror'),
  ...require('./meta'),
  ...require('./central'),
  ...require('./dashboard'),
};
