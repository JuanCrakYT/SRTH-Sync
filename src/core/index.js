'use strict';
module.exports = {
  ...require('./project'),
  ...require('./compiler'),
  ...require('./decompiler'),
  ...require('./parser'),
  sb3: require('./sb3'),
  zip: require('./zip'),
  blocks: require('./blocks'),
  extensions: require('./extensions'),
  run: require('./run'),
  canonical: require('./canonical').canonical,
};
Object.assign(module.exports, require('./fsutil'), { template: require('./template'), livepayload: require('./livepayload') });
Object.assign(module.exports, require('./pull'), require('./docs'));
module.exports.updater = require('./updater');
