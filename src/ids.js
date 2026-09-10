const crypto = require('crypto');
function id(prefix='id') { return `${prefix}_${crypto.randomBytes(6).toString('hex')}`; }
module.exports = { id };
