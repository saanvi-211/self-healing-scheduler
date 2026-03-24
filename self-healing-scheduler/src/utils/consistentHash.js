const crypto = require('crypto');

const hashKey = (key) => {
  const hash = crypto.createHash('md5').update(String(key)).digest('hex');
  return parseInt(hash.substring(0, 8), 16);
};

const consistentHash = (key, nodes) => {
  if (!nodes || nodes.length === 0) throw new Error('No nodes available');
  return nodes[hashKey(key) % nodes.length];
};

module.exports = { consistentHash, hashKey };
