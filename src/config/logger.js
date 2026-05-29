import pino from 'pino';
import pinoHttp from 'pino-http';

const isProduction = process.env.NODE_ENV === 'production';

const logger = pino({
  level: isProduction ? 'info' : 'debug',
  transport: !isProduction
    ? {
        target: 'pino-pretty',
        options: {
          colorize: true,
          translateTime: 'SYS:standard',
          ignore: 'pid,hostname',
        },
      }
    : undefined,
});

const loggerMiddleware = pinoHttp({
  logger,
  genReqId: function (req) {
    return req.id;
  },
  customLogLevel: function (res, err) {
    if (res.statusCode >= 400 && res.statusCode < 500) {
      return 'warn';
    } else if (res.statusCode >= 500 || err) {
      return 'error';
    }
    return 'info';
  },
  customSuccessMessage: function (res) {
    if (res.statusCode === 404) {
      return 'Resource not found';
    }
    return 'Request completed';
  },
  customErrorMessage: function (error, res) {
    return 'Request errored with status code: ' + res.statusCode;
  },
});

export { logger, loggerMiddleware };
