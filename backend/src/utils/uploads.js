const { unlink } = require('node:fs/promises');
const path = require('node:path');
const logger = require('./logger');

const uploadName = /^\/uploads\/[a-f0-9]{16}(?:\.[a-z0-9]{1,10})?$/i;

async function removeUpload(url) {
  if (!url || !uploadName.test(url)) return;
  try {
    await unlink(path.join(__dirname, '../../uploads', path.basename(url)));
  } catch (error) {
    if (error.code !== 'ENOENT') logger.error('Could not remove message attachment', error);
  }
}

module.exports = { uploadName, removeUpload };
