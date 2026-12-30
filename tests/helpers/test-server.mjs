// Servidor para os testes de interface: banco em memória e chave de acesso.
process.emitWarning = () => {};
const { createFinance } = await import('../../server/finance.js');
const { createFinanceServer } = await import('../../server/app.js');

const finance = createFinance(':memory:');
const server = createFinanceServer({ finance, apiKey: 'chave-da-interface-1', rateLimit: { limit: 100_000, windowMs: 60_000 } });
server.listen(0, '127.0.0.1', () => console.log(`PORT=${server.address().port}`));
process.on('SIGTERM', () => server.close(() => process.exit(0)));
