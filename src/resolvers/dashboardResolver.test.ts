import { expect, it } from 'vitest';
import sampleSnapshot from '../../resources/mocks/expected-risks.json';
import { handler } from './dashboardResolver';

it('returns the sample snapshot and its evidence through the dashboard invoke key', async () => {
  const result = await handler({
    call: { functionKey: 'getRiskSnapshot' },
    context: { extension: { project: { key: 'DEMO' } } },
  });

  expect(result).toEqual(sampleSnapshot);
});
