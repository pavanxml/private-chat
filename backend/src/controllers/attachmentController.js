const path = require('path');
const pool = require('../config/db');
const { AppError } = require('../middleware/errorHandler');
const { uploadName } = require('../utils/uploads');

async function getAttachment(req, res, next) {
  try {
    const { rows } = await pool.query(
      `SELECT file_url FROM messages WHERE id = $1 AND room_id = $2 AND message_type IN ('image', 'file')
       AND deleted_at IS NULL`,
      [req.params.messageId, req.params.id]
    );
    const relative = rows[0]?.file_url;
    if (!relative || !uploadName.test(relative)) {
      throw new AppError('Attachment is unavailable.', 404);
    }
    const root = path.join(__dirname, '../../uploads');
    res.sendFile(path.basename(relative), { root, headers: { 'Cache-Control': 'private, no-store' } }, (error) => {
      if (error) next(error.status === 404 ? new AppError('Attachment is unavailable.', 404) : error);
    });
  } catch (error) { next(error); }
}

module.exports = { getAttachment };
