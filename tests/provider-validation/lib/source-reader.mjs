import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { saveSourceResponse } from './source-capture.mjs';

const PROVIDER_VALIDATION_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = path.resolve(PROVIDER_VALIDATION_DIR, '../..');

function describeFetchError(error) {
    const cause = error?.cause ?? error;
    const code = typeof cause?.code === 'string' ? cause.code : null;
    const message = cause?.message ?? error?.message ?? 'Unknown fetch error';
    return {
        message: `${code ? `${code}: ` : ''}${message}`,
        ...(code ? { code } : {}),
    };
}

export class ProviderSourceFetchError extends Error {
    constructor(message, snapshot, options = {}) {
        super(message, options);
        this.name = 'ProviderSourceFetchError';
        this.snapshot = snapshot;
    }
}

export function createProviderReaderContext({
    definition,
    runDirectory,
    fetchImpl = globalThis.fetch,
    renderPage,
    timeoutMs = 30_000,
    requestIntervalMs = 400,
    maxRetries = 1,
    retryDelayMs = 500,
    saveCapture = true,
}) {
    if (!definition?.providerId) throw new TypeError('provider reader requires a providerId');
    if (!path.isAbsolute(runDirectory)) throw new TypeError('runDirectory must be absolute');
    if (typeof fetchImpl !== 'function') throw new TypeError('fetchImpl must be a function');

    const snapshots = [];
    let snapshotIndex = 0;
    let lastRequestStartedAt = 0;
    let requestQueue = Promise.resolve();

    const enqueue = (operation) => {
        const queued = requestQueue.then(operation);
        requestQueue = queued.then(() => undefined, () => undefined);
        return queued;
    };

    const fetchSource = (requestedUrl, init = {}) => enqueue(async () => {
        const {
            saveCapture: saveBody = saveCapture,
            maxRetries: retries = maxRetries,
            retryDelayMs: delayMs = retryDelayMs,
            requestIntervalMs: intervalMs = requestIntervalMs,
            ...fetchInit
        } = init;
        const retryLimit = Math.max(0, Math.min(1, Number(retries) || 0));
        let lastSnapshot = null;

        for (let attempt = 0; attempt <= retryLimit; attempt += 1) {
            const waitMs = Math.max(0, intervalMs - (Date.now() - lastRequestStartedAt));
            if (waitMs > 0) await new Promise((resolve) => setTimeout(resolve, waitMs));
            lastRequestStartedAt = Date.now();

            const responseMetadata = {
                providerId: definition.providerId,
                requestedUrl: String(requestedUrl),
                retrievedAt: new Date().toISOString(),
                httpStatus: null,
                contentType: null,
                savedPath: null,
                sha256: null,
            };
            let response;
            try {
                response = await fetchImpl(requestedUrl, {
                    ...fetchInit,
                    signal: fetchInit.signal ?? AbortSignal.timeout(timeoutMs),
                    redirect: fetchInit.redirect ?? 'follow',
                });
            } catch (error) {
                const details = describeFetchError(error);
                lastSnapshot = {
                    ...responseMetadata,
                    error: error.message,
                    ...(details.code ? { errorCode: details.code } : {}),
                    captureError: null,
                };
                snapshots.push(lastSnapshot);
                if (attempt < retryLimit) {
                    await new Promise((resolve) => setTimeout(resolve, delayMs));
                    continue;
                }
                throw new ProviderSourceFetchError(`Unable to fetch ${requestedUrl}: ${details.message}`, lastSnapshot, { cause: error });
            }

            const bytes = Buffer.from(await response.arrayBuffer());
            const contentType = response.headers.get('content-type');
            const saved = await saveSourceResponse({
                runDirectory,
                providerId: definition.providerId,
                index: ++snapshotIndex,
                bytes,
                contentType,
                saveCapture: saveBody,
            });
            lastSnapshot = {
                ...responseMetadata,
                httpStatus: response.status,
                contentType,
                ...saved,
            };
            snapshots.push(lastSnapshot);

            if (response.status >= 500 && attempt < retryLimit) {
                await new Promise((resolve) => setTimeout(resolve, delayMs));
                continue;
            }
            return {
                snapshot: lastSnapshot,
                ok: response.ok,
                bytes,
                text: bytes.toString('utf8'),
                json() {
                    return JSON.parse(bytes.toString('utf8'));
                },
            };
        }

        throw new ProviderSourceFetchError(`Unable to fetch ${requestedUrl}`, lastSnapshot);
    });

    return {
        definition,
        runDirectory,
        snapshots,
        fetchSource,
        async renderPage(url, options = {}) {
            if (typeof renderPage !== 'function') {
                throw new Error(`${definition.providerId}: this reader requires a browser renderer`);
            }
            const rendered = await enqueue(async () => {
                const intervalMs = options.requestIntervalMs ?? requestIntervalMs;
                const waitMs = Math.max(0, intervalMs - (Date.now() - lastRequestStartedAt));
                if (waitMs > 0) await new Promise((resolve) => setTimeout(resolve, waitMs));
                lastRequestStartedAt = Date.now();
                return renderPage(url, options);
            });
            const bytes = Buffer.from(rendered.html ?? '');
            const contentType = rendered.contentType ?? 'text/html; charset=utf-8';
            const saved = await saveSourceResponse({
                runDirectory,
                providerId: definition.providerId,
                index: ++snapshotIndex,
                bytes,
                contentType,
                saveCapture: options.saveCapture ?? saveCapture,
            });
            const snapshot = {
                providerId: definition.providerId,
                requestedUrl: rendered.requestedUrl ?? String(url),
                retrievedAt: rendered.retrievedAt ?? new Date().toISOString(),
                httpStatus: rendered.status ?? null,
                contentType,
                ...saved,
            };
            snapshots.push(snapshot);
            return { ...rendered, snapshot, html: bytes.toString('utf8') };
        },
    };
}

export async function loadProviderReader(definition) {
    if (typeof definition?.sourceReader !== 'string') {
        throw new TypeError(`${definition?.providerId ?? 'provider'}: sourceReader is missing`);
    }
    const absolutePath = path.resolve(PROVIDER_VALIDATION_DIR, definition.sourceReader);
    const relativePath = path.relative(PROVIDER_VALIDATION_DIR, absolutePath);
    if (relativePath.startsWith('..') || path.isAbsolute(relativePath)) {
        throw new Error(`${definition.providerId}: sourceReader path escapes tests/provider-validation`);
    }
    return import(pathToFileURL(absolutePath).href);
}

export async function readCurrentProviderSample(definition, context, { readerModule: suppliedReaderModule } = {}) {
    const readerModule = suppliedReaderModule ?? await loadProviderReader(definition);
    const read = readerModule.readCurrentSample ?? readerModule.default;
    if (typeof read !== 'function') {
        throw new TypeError(`${definition.providerId}: source reader must export readCurrentSample(context)`);
    }
    const result = await read(context);
    if (!result || !['sample', 'no-sample', 'unreadable'].includes(result.kind)) {
        throw new TypeError(`${definition.providerId}: source reader returned an invalid result kind`);
    }
    if (result.kind === 'sample' && !result.sample) {
        throw new TypeError(`${definition.providerId}: sample result must include sample data`);
    }
    return { ...result, snapshots: context.snapshots };
}

export function getProviderValidationRoot() {
    return PROVIDER_VALIDATION_DIR;
}

export function getRepositoryRoot() {
    return REPO_ROOT;
}
