import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
    createProviderReaderContext,
    ProviderSourceFetchError,
    readCurrentProviderSample,
} from './source-reader.mjs';

const temporaryDirectories = [];

async function makeRunDirectory() {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'awaria-provider-reader-'));
    temporaryDirectories.push(directory);
    return directory;
}

afterEach(async () => {
    await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

function fakeResponse(body, { status = 200, contentType = 'text/html; charset=utf-8' } = {}) {
    const bytes = Buffer.from(body);
    return {
        ok: status >= 200 && status < 300,
        status,
        url: 'https://utility.example/outages',
        headers: { get: (name) => name.toLowerCase() === 'content-type' ? contentType : null },
        arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    };
}

describe('provider source reader interface', () => {
    it('fetches and stores a response body with URL, timestamp, status, and hash evidence', async () => {
        const runDirectory = await makeRunDirectory();
        const context = createProviderReaderContext({
            definition: { providerId: 'test_provider' },
            runDirectory,
            fetchImpl: async () => fakeResponse('<p>test outage</p>'),
        });

        const response = await context.fetchSource('https://utility.example/outages');

        expect(response.ok).toBe(true);
        expect(response.text).toContain('test outage');
        expect(response.snapshot).toMatchObject({
            providerId: 'test_provider',
            requestedUrl: 'https://utility.example/outages',
            httpStatus: 200,
            contentType: 'text/html; charset=utf-8',
        });
        expect(response.snapshot.retrievedAt).toMatch(/Z$/);
        expect(response.snapshot.sha256).toMatch(/^[a-f\d]{64}$/);
        expect(await readFile(path.join(runDirectory, response.snapshot.savedPath), 'utf8'))
            .toBe('<p>test outage</p>');
    });

    it('records source request failures and preserves error context', async () => {
        const context = createProviderReaderContext({
            definition: { providerId: 'test_provider' },
            runDirectory: await makeRunDirectory(),
            fetchImpl: async () => { throw new Error('connection refused'); },
        });

        await expect(context.fetchSource('https://utility.example/outages'))
            .rejects.toBeInstanceOf(ProviderSourceFetchError);
        expect(context.snapshots[0]).toMatchObject({
            providerId: 'test_provider',
            httpStatus: null,
            error: 'connection refused',
        });
    });

    it('includes the underlying TLS cause and code in fetch failures', async () => {
        const cause = Object.assign(new Error('unable to verify the first certificate'), {
            code: 'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
        });
        const context = createProviderReaderContext({
            definition: { providerId: 'test_provider' },
            runDirectory: await makeRunDirectory(),
            fetchImpl: async () => { throw new TypeError('fetch failed', { cause }); },
        });

        await expect(context.fetchSource('https://utility.example/outages'))
            .rejects.toThrow(/UNABLE_TO_VERIFY_LEAF_SIGNATURE: unable to verify the first certificate/);
        expect(context.snapshots[0]).toMatchObject({
            error: 'fetch failed',
            errorCode: 'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
        });
    });

    it('forwards state options through a browser renderer and saves the rendered source', async () => {
        const calls = [];
        const context = createProviderReaderContext({
            definition: { providerId: 'browser_provider' },
            runDirectory: await makeRunDirectory(),
            renderPage: async (url, options) => {
                calls.push({ url, options });
                return { url, status: 200, html: '<main>planned notice</main>' };
            },
        });

        const rendered = await context.renderPage('https://utility.example/list', { state: 'planned' });

        expect(calls[0].options).toEqual({ state: 'planned' });
        expect(rendered.html).toContain('planned notice');
        expect(rendered.snapshot).toMatchObject({ httpStatus: 200, contentType: 'text/html; charset=utf-8' });
    });

    it('serializes concurrent source requests and retries one transient server failure', async () => {
        const runDirectory = await makeRunDirectory();
        let active = 0;
        let maximumActive = 0;
        let attempts = 0;
        const context = createProviderReaderContext({
            definition: { providerId: 'test_provider' },
            runDirectory,
            requestIntervalMs: 0,
            retryDelayMs: 0,
            fetchImpl: async () => {
                active += 1;
                maximumActive = Math.max(maximumActive, active);
                await new Promise((resolve) => setTimeout(resolve, 10));
                active -= 1;
                attempts += 1;
                return attempts === 1
                    ? fakeResponse('temporary error', { status: 503 })
                    : fakeResponse('recovered');
            },
        });

        const [first, second] = await Promise.all([
            context.fetchSource('https://utility.example/one'),
            context.fetchSource('https://utility.example/two'),
        ]);

        expect(maximumActive).toBe(1);
        expect(attempts).toBe(3);
        expect(context.snapshots.map((snapshot) => snapshot.httpStatus)).toEqual([503, 200, 200]);
        expect(first.ok).toBe(true);
        expect(second.ok).toBe(true);
    });

    it('does not retry rate-limited responses', async () => {
        let attempts = 0;
        const context = createProviderReaderContext({
            definition: { providerId: 'test_provider' },
            runDirectory: await makeRunDirectory(),
            requestIntervalMs: 0,
            maxRetries: 1,
            retryDelayMs: 0,
            fetchImpl: async () => {
                attempts += 1;
                return fakeResponse('rate limited', { status: 429 });
            },
        });

        const response = await context.fetchSource('https://utility.example/outages');

        expect(response.ok).toBe(false);
        expect(attempts).toBe(1);
    });

    it('classifies sample, no-sample, and unreadable reader outcomes without losing evidence', async () => {
        const definition = { providerId: 'test_provider', sourceReader: './source-readers/fake.mjs' };
        const snapshot = { providerId: 'test_provider', requestedUrl: 'https://utility.example/list' };
        const context = { snapshots: [snapshot] };
        const sample = { noticeKey: 'n1', street: 'Sample Street' };

        await expect(readCurrentProviderSample(definition, context, {
            readerModule: { readCurrentSample: async () => ({ kind: 'sample', sample }) },
        })).resolves.toMatchObject({ kind: 'sample', sample, snapshots: [snapshot] });

        await expect(readCurrentProviderSample(definition, context, {
            readerModule: { readCurrentSample: async () => ({ kind: 'no-sample', reason: 'No current notice.' }) },
        })).resolves.toMatchObject({ kind: 'no-sample', reason: 'No current notice.' });

        await expect(readCurrentProviderSample(definition, context, {
            readerModule: { readCurrentSample: async () => ({ kind: 'unreadable', reason: 'Unexpected markup.' }) },
        })).resolves.toMatchObject({ kind: 'unreadable', reason: 'Unexpected markup.' });

        await expect(readCurrentProviderSample(definition, context, {
            readerModule: { readCurrentSample: async () => ({ kind: 'unknown' }) },
        })).rejects.toThrow(/invalid result kind/i);
    });
});
