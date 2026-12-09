const express = require('express');
const { requireAdmin } = require('../middleware/auth');
const credentialController = require('../controllers/credentialController');

const router = express.Router();

router.use(requireAdmin);

router.patch('/:credId/revoke', credentialController.changeCredential);
router.delete('/:credId', credentialController.changeCredential);

module.exports = router;
