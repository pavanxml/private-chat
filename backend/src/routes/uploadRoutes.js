const express = require('express');
const multer = require('multer');
const path = require('path');
const crypto = require('crypto');
const { requireGuest } = require('../middleware/auth');
const { uploadFile } = require('../controllers/uploadController');

const { sendVoice, getVoice, requireRoomAccess } = require('../controllers/voiceController');
const { getAttachment } = require('../controllers/attachmentController');
const { getPushKey, saveSubscription, deleteSubscription } = require('../controllers/pushController');
const { AppError } = require('../middleware/errorHandler');

const router = express.Router();
const recording = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024, files: 1, fields: 1, fieldSize: 128 },
});

// Store files with unique names to avoid collisions
const storage = multer.diskStorage({
  destination: path.join(__dirname, '../../uploads'),
  filename: (_req, file, cb) => {
    const unique = crypto.randomBytes(8).toString('hex');
    const ext = path.extname(file.originalname);
    cb(null, unique + (/^\.[a-z0-9]{1,10}$/i.test(ext) ? ext : ''));
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 20 * 1024 * 1024 }, // 20 MB
  fileFilter: (_req, file, cb) => {
    // Allow images and common document types
    const allowed = [
      'image/jpeg', 'image/png', 'image/gif', 'image/webp',
      'application/pdf',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.ms-excel',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'text/plain', 'text/csv',
      'application/zip', 'application/x-zip-compressed',
      'video/mp4', 'video/webm',
      'audio/mpeg', 'audio/ogg', 'audio/wav',
    ];
    if (allowed.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error(`File type not allowed: ${file.mimetype}`));
    }
  },
});

router.use(requireGuest);
router.post('/:id/upload', requireRoomAccess, upload.single('file'), uploadFile);
router.post('/:id/voice', requireRoomAccess, (req, res, next) => {
  recording.single('audio')(req, res, (error) => {
    next(error ? new AppError('The voice recording could not be uploaded. The limit is 2 MB.', 400) : undefined);
  });
}, sendVoice);
router.get('/:id/voice/:messageId([0-9]{1,18})', requireRoomAccess, getVoice);

router.get('/:id/attachment/:messageId([0-9]{1,18})', requireRoomAccess, getAttachment);
router.get('/:id/push', requireRoomAccess, getPushKey);
router.put('/:id/push', requireRoomAccess, saveSubscription);
router.delete('/:id/push', deleteSubscription);
module.exports = router;
