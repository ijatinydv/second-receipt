import { traceFor } from '../dist/src/campaign.js';
import { djangoControl } from '../dist/src/django-control.js';

for (const index of [0, 1, 2, 3]) {
  const trace = traceFor(index);
  const result = await djangoControl(trace);
  console.log({trace, ...result});
}
