const env = require('../config/env');
const { maskMongoUri } = require('../config/db');

function errorHandler(err, req, res, next) {
  console.error('[Error]', maskMongoUri(err?.message || '') || err?.name || 'Error');

  // Mongoose duplicate key error (code 11000)
  if (err.code === 11000) {
    const field = Object.keys(err.keyPattern || {})[0] || 'field';
    return res.status(409).json({
      success: false,
      error: {
        code: 'CONFLICT',
        message: `An account with this ${field} already exists.`
      }
    });
  }

  // Mongoose validation error
  if (err.name === 'ValidationError') {
    const firstMessage = Object.values(err.errors || {})[0]?.message || 'Validation failed';
    return res.status(400).json({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: firstMessage
      }
    });
  }

  // Mongoose invalid ObjectId / CastError
  if (err.name === 'CastError') {
    return res.status(400).json({
      success: false,
      error: {
        code: 'INVALID_ID',
        message: `Invalid ${err.path || 'identifier'} format.`
      }
    });
  }

  // Zod validation error
  if (err.name === 'ZodError') {
    return res.status(400).json({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: err.errors[0]?.message || 'Validation error',
        details: err.errors
      }
    });
  }

  // JWT errors
  if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') {
    return res.status(401).json({
      success: false,
      error: {
        code: 'UNAUTHENTICATED',
        message: 'Invalid or expired session token.'
      }
    });
  }

  // Multer upload limit / file errors
  if (err.name === 'MulterError') {
    return res.status(400).json({
      success: false,
      error: {
        code: err.code || 'UPLOAD_ERROR',
        message: err.message || 'File upload failed.'
      }
    });
  }

  const statusCode = err.statusCode || 500;
  const code = err.errorCode || 'INTERNAL_SERVER_ERROR';
  const message = maskMongoUri(err.message || '') || 'An unexpected error occurred';

  res.status(statusCode).json({
    success: false,
    error: {
      code,
      message,
      ...(env.NODE_ENV === 'development' ? { stack: maskMongoUri(err.stack || '') } : {})
    }
  });
}

module.exports = errorHandler;
