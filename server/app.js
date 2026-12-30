/**
 * API do app de finanças. Feito para rodar na sua máquina; se ficar aberto na rede, defina API_KEY.
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import { HttpError, createHttpServer, createRouter, readJson, sendJson } from './http.js';

const digest = (s) => createHash('sha256').update(String(s)).digest();

/** Corpo cru (OFX pode vir em Windows-1252: quem decodifica é o leitor do extrato). */
async function readBytes(req, limit = 2 * 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new HttpError(413, 'payload_too_large', 'O arquivo passa de 2 MB.');
    chunks.push(chunk);
  }
  if (!size) throw new HttpError(422, 'validation_failed', 'Envie o arquivo do extrato.', { arquivo: 'Envie o arquivo do extrato.' });
  return Buffer.concat(chunks);
}

export function createFinanceServer({ finance, apiKey = '', staticDir = null, trustProxy = false, demo = false, rateLimit = { limit: 600, windowMs: 60_000 } }) {
  const expected = apiKey ? digest(apiKey) : null;
  const guard = (handler) => async (ctx) => {
    if (expected) {
      const given = ctx.req.headers['x-api-key'];
      if (!given) throw new HttpError(401, 'missing_key', 'Informe a chave de acesso.');
      if (!timingSafeEqual(digest(given), expected)) throw new HttpError(401, 'invalid_key', 'Chave de acesso inválida.');
    }
    return handler(ctx);
  };
  const json = (status, fn) => guard(async (ctx) => sendJson(ctx.res, status, await fn(ctx)));
  const body = (fn) => async (ctx) => fn(ctx, await readJson(ctx.req));
  const n = (v, fallback, max) => Math.min(max, Math.max(1, Number(v) || fallback));

  const router = createRouter()
    .get('/api/config', json(200, () => ({ demo, today: finance.today(), keyRequired: Boolean(expected) })))
    .get('/api/resumo', json(200, ({ query }) => finance.summary(query.get('mes') ?? undefined)))
    .get('/api/meses', json(200, ({ query }) => finance.months(n(query.get('n'), 12, 36))))
    .get('/api/patrimonio', json(200, ({ query }) => finance.netWorth(n(query.get('meses'), 12, 60))))

    .get('/api/contas', json(200, ({ query }) => finance.listAccounts({ archived: query.get('arquivadas') === '1' })))
    .post('/api/contas', json(201, body((_, b) => finance.createAccount(b))))
    .get('/api/contas/:id', json(200, ({ params }) => finance.getAccount(params.id)))
    .patch('/api/contas/:id', json(200, body(({ params }, b) => finance.updateAccount(params.id, b))))
    .delete('/api/contas/:id', json(200, ({ params }) => finance.removeAccount(params.id)))
    .get('/api/contas/:id/faturas', json(200, ({ params }) => finance.statements(params.id)))
    .get('/api/contas/:id/faturas/:ref', json(200, ({ params }) => finance.statement(params.id, params.ref)))
    .post('/api/contas/:id/faturas/:ref/pagar', json(201, body(({ params }, b) => finance.payStatement(params.id, params.ref, b))))
    .post('/api/contas/:id/extrato/previa', json(200, async ({ params, req }) => finance.parseStatementFile(params.id, await readBytes(req))))
    .post(
      '/api/contas/:id/extrato',
      json(201, async ({ params, req, query }) => {
        let overrides = {};
        try {
          overrides = JSON.parse(query.get('categorias') ?? '{}');
        } catch {
          /* sem ajustes */
        }
        return finance.importStatement(params.id, await readBytes(req), { categories: overrides });
      }),
    )

    .get('/api/lancamentos', json(200, ({ query }) => finance.listTx({ month: query.get('mes') || undefined, account: query.get('conta') || undefined, category: query.get('categoria') || undefined, q: query.get('q') || undefined })))
    .post('/api/lancamentos', json(201, body((_, b) => finance.createTx(b))))
    .get('/api/lancamentos/:id', json(200, ({ params }) => finance.getTx(params.id)))
    .patch('/api/lancamentos/:id', json(200, body(({ params }, b) => finance.updateTx(params.id, b))))
    .delete('/api/lancamentos/:id', json(200, ({ params, query }) => finance.removeTx(params.id, { group: query.get('parcelas') === 'todas' })))

    .get('/api/categorias', json(200, () => finance.categories()))
    .post('/api/categorias', json(201, body((_, b) => finance.createCategory(b))))
    .patch('/api/categorias/:key', json(200, body(({ params }, b) => finance.updateCategory(params.key, b))))
    .get('/api/regras', json(200, () => finance.rules()))
    .post('/api/regras', json(201, body((_, b) => finance.createRule(b))))
    .delete('/api/regras/:id', json(200, ({ params }) => finance.removeRule(params.id)))

    .get('/api/fixas', json(200, () => finance.listRecurring()))
    .post('/api/fixas', json(201, body((_, b) => finance.createRecurring(b))))
    .patch('/api/fixas/:id', json(200, body(({ params }, b) => finance.updateRecurring(params.id, b))))
    .delete('/api/fixas/:id', json(200, ({ params }) => finance.removeRecurring(params.id)))
    .post('/api/fixas/:id/lancar', json(201, body(({ params }, b) => finance.launchRecurring(params.id, b))))

    .get('/api/metas', json(200, () => finance.listGoals()))
    .post('/api/metas', json(201, body((_, b) => finance.createGoal(b))))
    .patch('/api/metas/:id', json(200, body(({ params }, b) => finance.updateGoal(params.id, b))))
    .delete('/api/metas/:id', json(200, ({ params }) => finance.removeGoal(params.id)))
    .post('/api/metas/:id/aportes', json(201, body(({ params }, b) => finance.contribute(params.id, b))))
    .delete('/api/metas/:id/aportes/:aporte', json(200, ({ params }) => finance.removeContribution(params.id, params.aporte)));

  return createHttpServer({ router, staticDir, rateLimit, trustProxy });
}
