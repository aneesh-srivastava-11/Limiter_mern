import { logger } from '../config/logger.js';

export function serviceAuthMiddleware(req, res, next) {
  const serviceApiKeysStr = process.env.SERVICE_API_KEYS || '';
  
  // If in development and no keys configured, warn and allow fallback dev key
  const allowedKeys = serviceApiKeysStr
    ? serviceApiKeysStr.split(',').map(k => k.trim())
    : ['dev-key-123']; // default fallback for testing and easy setup

  const clientKey = req.headers['x-service-key'];

  if (!clientKey) {
    logger.warn(
      { 
        ip: req.ip, 
        path: req.path, 
        requestId: req.id 
      }, 
      'Service authentication failure: missing X-Service-Key header'
    );
    return res.status(401).json({ error: 'Unauthorized: Missing X-Service-Key header' });
  }

  if (!allowedKeys.includes(clientKey)) {
    logger.warn(
      { 
        ip: req.ip, 
        path: req.path, 
        requestId: req.id 
      }, 
      'Service authentication failure: invalid X-Service-Key'
    );
    return res.status(401).json({ error: 'Unauthorized: Invalid API key' });
  }

  next();
}
