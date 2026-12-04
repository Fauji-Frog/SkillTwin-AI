const express = require('express');
const { authenticate, requireRole } = require('../middleware/auth');
const { askCoach, MAX_MESSAGE_LENGTH } = require('../services/coachService');

const router = express.Router();

/**
 * POST /api/coach (Student only)
 * Body: { message } (max 800 characters)
 */
router.post('/coach', authenticate, requireRole('student'), async (req, res, next) => {
  try {
    const rawMessage = req.body?.message;
    if (typeof rawMessage !== 'string' || !rawMessage.trim()) {
      return res.status(400).json({
        success: false,
        error: {
          code: 'INVALID_MESSAGE',
          message: 'Please enter a message for the Skill Coach.'
        }
      });
    }

    const trimmed = rawMessage.trim();
    if (trimmed.length > MAX_MESSAGE_LENGTH) {
      return res.status(400).json({
        success: false,
        error: {
          code: 'MESSAGE_TOO_LONG',
          message: `Message must be ${MAX_MESSAGE_LENGTH} characters or fewer.`
        }
      });
    }

    const result = await askCoach({
      profileId: req.user.profileId,
      message: trimmed
    });

    return res.status(200).json({
      success: true,
      data: result,
      answer: result.answer,
      mode: result.mode,
      toolsUsed: result.toolsUsed
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
