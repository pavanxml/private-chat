const express = require('express');
const { body, param } = require('express-validator');
const validate = require('../middleware/validate');
const { requireAdmin } = require('../middleware/auth');
const roomController = require('../controllers/roomController');
const credentialController = require('../controllers/credentialController');
const messageController = require('../controllers/messageController');
const { getVoice } = require('../controllers/voiceController');
const { getAttachment } = require('../controllers/attachmentController');

const router = express.Router();

// All room management routes require Admin authentication.
router.use(requireAdmin);

router.post(
  '/',
  [body('name').trim().isLength({ min: 1, max: 128 }).withMessage('Room name is required (max 128 chars).')],
  validate,
  roomController.createRoom
);

router.get('/', roomController.listRooms);
router.post('/lookup-by-mobile', roomController.findRoomByOwnerPhone);
router.get('/deletion-requests', roomController.listDeletionRequests);
const deletionRequestId = [param('requestId').isInt({ min: 1, max: 2147483647 }), validate];
router.post('/deletion-requests/:requestId/approve', deletionRequestId, roomController.approveDeletionRequest);
router.delete('/deletion-requests/:requestId', deletionRequestId, roomController.dismissDeletionRequest);
router.get('/:id', roomController.getRoom);
router.patch('/:id/close', roomController.closeRoom);
router.patch('/:id/reopen', roomController.reopenRoom);
router.delete('/:id', roomController.deleteRoom);
router.delete('/:id/messages', roomController.clearMessages);

// Credentials nested under rooms
router.post(
  '/:id/credentials',
  [body('expiresInHours').optional().isFloat({ min: 0.1, max: 24 * 30 })],
  validate,
  credentialController.generateCredentials
);
router.get('/:id/credentials', credentialController.listCredentials);

// Presence & history nested under rooms (admin view)
router.get('/:id/users', messageController.getOnlineUsers);
router.delete('/:id/users/:socketId', messageController.removeUser);
router.get('/:id/messages', messageController.getRoomMessages);
router.get('/:id/voice/:messageId([0-9]{1,18})', getVoice);
router.get('/:id/attachment/:messageId([0-9]{1,18})', getAttachment);

module.exports = router;
