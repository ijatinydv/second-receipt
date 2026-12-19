import { runCrash } from './crash.js';
import { investigate } from './investigate.js';

const trace = await investigate(Number(process.argv[2] ?? 42));
const before = await runCrash('before-commit');
const after = await runCrash('after-commit');
console.log(JSON.stringify({ trace, recovery: [before, after] }, null, 2));
