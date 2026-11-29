/**
 * Change-set route: the single roadmap write path (D-22).
 * authenticate -> setRequestContext (tenant transaction) -> requireRole('editor') -> the change
 * engine on request.dbClient. The body schema is deliberately coarse: Fastify's default Ajv strips
 * and coerces, so strict validation (unknown fields, types, limits) is core validateOps, which the
 * engine runs on the raw body. Request bodies are never logged.
 */

import { applyChangeSet } from '../services/changeEngine.js';

export default async function changesetsRoutes(fastify) {
  const commonPreHandler = [fastify.authenticate, fastify.setRequestContext];

  // POST /workspaces/:workspaceId/changesets: apply one change set (editor+)
  fastify.post('/workspaces/:workspaceId/changesets', {
    preHandler: [...commonPreHandler, fastify.requireRole('editor')],
    schema: {
      params: {
        type: 'object',
        properties: { workspaceId: { type: 'string', format: 'uuid' } },
        required: ['workspaceId'],
      },
      body: {
        type: 'object',
        required: ['ops'],
        properties: {
          ops: { type: 'array', maxItems: 500, items: { type: 'object' } },
          expected: { type: 'object' },
        },
      },
    },
  }, async (request, reply) => {
    const { workspaceId } = request.params;
    const { ops, expected } = request.body;
    const { status, body } = await applyChangeSet(request.dbClient, {
      orgId: request.orgId,
      workspaceId,
      ops,
      expected,
    });
    return reply.status(status).send(body);
  });
}
