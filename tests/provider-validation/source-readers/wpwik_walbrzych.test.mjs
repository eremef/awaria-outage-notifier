import { expect, it } from 'vitest';
import { addWaterReaderFixtureTest } from './water-test-fixtures.mjs';
import { readCurrentSample, readerConfig } from './wpwik_walbrzych.mjs';

it(`${readerConfig.providerId} source adapter fixture`,
    async () => addWaterReaderFixtureTest(expect, readerConfig, readCurrentSample),
);

