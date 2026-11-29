import { expect, it } from 'vitest';
import { addWaterReaderFixtureTest } from './water-test-fixtures.mjs';
import { readCurrentSample, readerConfig } from './wodociagi_bialostockie.mjs';

it(`${readerConfig.providerId} source adapter fixture`,
    async () => addWaterReaderFixtureTest(expect, readerConfig, readCurrentSample),
);

