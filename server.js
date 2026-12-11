'use strict';
// CyberOS entry file for Hostinger and other managed Node hosts.
// CommonJS on purpose: it starts the server both on `node server.js` and when a host's startup wrapper
// require()s this file (an ES module checking process.argv[1] would never start in that case).
const path = require('node:path');
const { pathToFileURL } = require('node:url');

import(pathToFileURL(path.join(__dirname, 'server.mjs')).href)
  .then((app) => app.start())
  .catch((error) => {
    console.error('[CyberOS] could not start:', error);
    process.exit(1);
  });
