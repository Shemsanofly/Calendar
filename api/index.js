// Where Vercel starts. vercel.json sends every address here, except the files in public/.
import { createClient } from '@libsql/client/web';
import { openDb } from '../src/store.js';
import { NotSetUp, makeHandler } from '../src/web.js';

const { TURSO_DATABASE_URL: url, TURSO_AUTH_TOKEN: authToken } = process.env;

const answer = makeHandler(async () => {
  if (!url) throw new NotSetUp('TURSO_DATABASE_URL is missing.');
  return openDb(createClient({ url, authToken }));
}, process.env);

export default { fetch: answer };
