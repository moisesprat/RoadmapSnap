/**
 * Lite import routes (IMP-01, D-17, D-20): the uploaded config.js arrives as JSON { filename, source } and is read as data
 * by the literal-only evaluator, never executed. authenticate -> setRequestContext (tenant transaction) ->
 * requireRole('editor') -> the import service on request.dbClient. The source is never logged.
 */

import { previewLiteImport, confirmLiteImport } from '../services/liteImport/index.js';

const BODY_LIMIT = 600 * 1024;
const SOURCE_MAX_BYTES = 512 * 1024;

function tooLarge(reply) {
  return reply.status(413).send({
    error: 'Payload Too Large',
    message: 'This file is larger than 512 KiB. Choose a smaller file.',
    code: 'FILE_TOO_LARGE',
  });
}

export default async function importsRoutes(fastify) {
  const commonPreHandler = [fastify.authenticate, fastify.setRequestContext];

  // POST /imports/lite/preview: the report and the saved payload for an uploaded config.js (editor+)
  fastify.post('/imports/lite/preview', {
    bodyLimit: BODY_LIMIT,
    preHandler: [...commonPreHandler, fastify.requireRole('editor')],
    schema: {
      body: {
        type: 'object',
        required: ['source'],
        properties: {
          filename: { type: 'string', maxLength: 255 },
          source: { type: 'string' },
        },
      },
    },
  }, async (request, reply) => {
    const { filename, source } = request.body;
    if (Buffer.byteLength(source, 'utf8') > SOURCE_MAX_BYTES) return tooLarge(reply);
    const { status, body } = previewLiteImport({ filename, source });
    return reply.status(status).send(body);
  });

  // POST /imports/lite: re-parse the source and create a NEW workspace from it in this request's transaction (editor+).
  // The body has no model field: a client-sent model, ops or preview is never read.
  fastify.post('/imports/lite', {
    bodyLimit: BODY_LIMIT,
    preHandler: [...commonPreHandler, fastify.requireRole('editor')],
    schema: {
      body: {
        type: 'object',
        required: ['name', 'source'],
        properties: {
          name: { type: 'string', minLength: 1, maxLength: 200 },
          filename: { type: 'string', maxLength: 255 },
          source: { type: 'string' },
        },
      },
    },
  }, async (request, reply) => {
    const { name, filename, source } = request.body;
    if (Buffer.byteLength(source, 'utf8') > SOURCE_MAX_BYTES) return tooLarge(reply);
    const { status, body } = await confirmLiteImport(request.dbClient, {
      orgId: request.orgId,
      userId: request.dbUser.id,
      name,
      filename,
      source,
    });
    return reply.status(status).send(body);
  });
}
