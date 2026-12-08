const path = require('path');
const pool = require('../config/db');
const { AppError } = require('../middleware/errorHandler');

async function getAttachment(req, res, next) {
  try {
    const { rows } = await pool.query(
      'SELECT file_url FROM messages WHERE id = $1 AND room_id = $2 AND message_type IN (\'image\', \'file\')',
      [req.params.messageId, req.guest.roomId]
    );
    const relative = rows[0]?.file_url;
    if (!relative || !/^\/uploads\/[a-f0-9]{16}(?:\.[a-z0-9]{1,10})?$/i.test(relative)) {
      throw new AppError('Attachment is unavailable.', 404);
    }
    const root = path.join(__dirname, '../../uploads');
    res.sendFile(path.basename(relative), { root, headers: { 'Cache-Control': 'private, no-store' } }, (error) => {
      if (error) next(error.status === 404 ? new AppError('Attachment is unavailable.', 404) : error);
    });
  } catch (error) { next(error); }
}

module.exports = { getAttachment };
