import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { connectToDesktopWebView, startDesktopApp } from './lib/desktop-app.mjs';
import { launchSourceBrowser } from './lib/browser-renderer.mjs';
import { TauriAppBridge } from './lib/tauri-bridge.mjs';
import { writeMarkdownReport } from './lib/report.mjs';
import { validateOutageSample, validateValidationRun } from './lib/model.mjs';
import { loadProviderManifest } from './lib/manifest.mjs';
import {
    classifyAddressResolution,
    classifyAlertSelection,
    classifyAppFreshness,
    classifySourceException,
    classifySourceReaderResult,
    classifyTimeComparison,
    excludedProviderResult,
    interruptedProviderResult,
    skippedProviderResult,
    failedProviderResult,
} from './lib/outcomes.mjs';
import {
    createProviderReaderContext,
    getRepositoryRoot,
    readCurrentProviderSample,
} from './lib/source-reader.mjs';
import { compareDateTime, normalizeDateTime } from './lib/time.mjs';

const REPO_ROOT = getRepositoryRoot();
const MESSAGE_STOP_WORDS = new Set([
    'awaria', 'przerwa', 'przerwy', 'wyłączenie', 'wyłączenia', 'dostawie', 'dostawy',
    'wody', 'ciepła', 'energii', 'planowane', 'awaryjne', 'ulica', 'ul', 'oraz', 'przy',
]);

function normalizeMatchText(value) {
    return String(value ?? '')
        .toLocaleLowerCase('pl-PL')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim()
        .replace(/\s+/g, ' ');
}

function streetVariants(value) {
    const normalized = normalizeMatchText(value);
    const withoutType = normalized.replace(/^(?:ulica|ul|aleja|al|plac|pl|osiedle|os|rondo)\s+/u, '').trim();
    return [...new Set([normalized, withoutType].filter(Boolean))];
}

function messageTokens(value) {
    return [...new Set(normalizeMatchText(value)
        .split(' ')
        .filter((token) => token.length >= 5 && !MESSAGE_STOP_WORDS.has(token)))];
}

function intervalMatchScore(alert, sample, timeZone) {
    if (!alert?.startDate || !alert?.endDate) return 0;
    try {
        const startMatches = normalizeDateTime(alert.startDate, { timeZone }).epochMs === Date.parse(sample.sourceStart);
        const endMatches = normalizeDateTime(alert.endDate, { timeZone }).epochMs === Date.parse(sample.sourceEnd);
        return (startMatches ? 10 : 0) + (endMatches ? 10 : 0);
    } catch {
        return 0;
    }
}

function scoreAlert(alert, providerId, sample, timeZone) {
    if (alert?.source !== providerId) return null;
    const appText = normalizeMatchText(`${alert.location ?? ''} ${alert.message ?? ''}`);
    const streetMatch = [sample.street, ...(sample.streetAliases ?? [])]
        .flatMap((street) => streetVariants(street))
        .some((street) => appText.includes(street));
    const locality = normalizeMatchText(sample.locality);
    const localityMatch = locality !== '' && appText.includes(locality);
    const addressMatch = alert.addressIndex === 0 && alert.isLocal === true;
    if (!streetMatch && !addressMatch) return null;

    const sourceTokens = messageTokens(sample.sourceMessage);
    const overlap = sourceTokens.filter((token) => appText.includes(token)).length;
    const messageScore = sourceTokens.length ? overlap / sourceTokens.length : 0;
    return (streetMatch ? 10 : 0)
        + (localityMatch ? 3 : 0)
        + (addressMatch ? 2 : 0)
        + messageScore
        + intervalMatchScore(alert, sample, timeZone);
}

export function selectMatchingAlert(alerts, providerId, sample, timeZone = 'Europe/Warsaw') {
    const ranked = (Array.isArray(alerts) ? alerts : [])
        .map((alert) => ({ alert, score: scoreAlert(alert, providerId, sample, timeZone) }))
        .filter((entry) => entry.score != null)
        .sort((a, b) => b.score - a.score);
    if (ranked.length === 0) return { kind: 'missing' };
    if (ranked.length > 1 && ranked[0].score === ranked[1].score) return { kind: 'ambiguous' };
    return { kind: 'matched', alert: ranked[0].alert };
}

function providerName(providerId, catalogById) {
    const entry = catalogById?.get?.(providerId);
    return entry?.labels?.frontend?.name?.en
        ?? entry?.labels?.frontend?.name?.pl
        ?? entry?.labels?.rust?.name?.pl
        ?? providerId;
}

async function recheckAfterMissingAlert(definition, context, sample, readSample) {
    try {
        const current = await readSample(definition, context);
        if (current.kind === 'no-sample') {
            return { noCurrentSample: true, reason: current.reason ?? 'The source no longer has a qualifying notice.' };
        }
        if (current.kind !== 'sample') {
            return { changed: true, reason: current.reason ?? 'The source could not be re-read after the app fetch.' };
        }
        if (current.sample.noticeKey !== sample.noticeKey) return { changed: true, reason: 'The selected notice changed before Awaria returned an alert.' };
        return { changed: false };
    } catch (error) {
        return { changed: true, reason: `The source could not be rechecked after the app fetch: ${error.message}` };
    }
}

export async function runProviderRoster({
    providers,
    catalogById,
    bridge,
    runDirectory,
    readSample = readCurrentProviderSample,
    readerContextFactory = (definition) => createProviderReaderContext({ definition, runDirectory }),
    now = () => new Date(),
    shouldStop = () => false,
    onResult = async () => {},
} = {}) {
    if (!Array.isArray(providers)) throw new TypeError('providers must be an array');
    if (!bridge) throw new TypeError('bridge is required');

    const results = [];
    let completed = true;

    for (let index = 0; index < providers.length; index += 1) {
        const definition = providers[index];
        if (shouldStop()) {
            completed = false;
            for (const notReached of providers.slice(index)) {
                results.push(interruptedProviderResult(notReached, catalogById));
                await onResult(results.at(-1), { completed, results });
            }
            break;
        }

        let result;
        if (definition.eligibility === 'excluded') {
            result = excludedProviderResult(definition, catalogById);
        } else {
            let context = { snapshots: [] };
            let sourceResult;
            try {
                context = await readerContextFactory(definition);
                sourceResult = await readSample(definition, context);
            } catch (error) {
                const evidence = context.snapshots ?? (error.snapshot ? [error.snapshot] : []);
                result = classifySourceException(definition, catalogById, error, evidence);
            }

            if (!result) result = classifySourceReaderResult(definition, catalogById, sourceResult);
            if (!result && sourceResult.kind === 'sample') {
                const sample = sourceResult.sample;
                let sampleValidationError;
                try {
                    validateOutageSample(sample);
                } catch (error) {
                    sampleValidationError = error;
                }
                if (sampleValidationError) {
                    result = failedProviderResult(definition, catalogById, 'source-extraction', sampleValidationError.message, {
                        sample, evidence: sourceResult.snapshots ?? [],
                    });
                } else {
                    let sampleEnd;
                    try {
                        sampleEnd = normalizeDateTime(sample.sourceEndRaw, { timeZone: definition.timeZone });
                    } catch (error) {
                        result = failedProviderResult(definition, catalogById, 'source-extraction', `Source end time could not be normalized: ${error.message}`, {
                            sample, evidence: sourceResult.snapshots ?? [],
                        });
                    }
                    if (!result && sampleEnd.epochMs <= now().getTime()) {
                        result = skippedProviderResult(definition, catalogById, 'sample-selection', 'The selected notice has already ended.', {
                            sample, evidence: sourceResult.snapshots ?? [],
                        });
                    } else if (!result) {
                        let resolution;
                        try {
                            resolution = await bridge.resolveAddress(sample);
                        } catch (error) {
                            resolution = { ok: false, reason: `TERYT address resolution failed: ${error.message}` };
                        }
                        const resolutionResult = classifyAddressResolution(definition, catalogById, sample, resolution, sourceResult.snapshots ?? []);
                        if (resolutionResult) {
                            result = resolutionResult;
                        } else {
                            try {
                                await bridge.saveProviderSettings(definition.providerId, resolution.address);
                                const response = await bridge.fetchProvider(definition.providerId);
                                const matching = selectMatchingAlert(response.alerts, definition.providerId, {
                                    ...sample,
                                    streetAliases: resolution.streetAliases ?? [],
                                }, definition.timeZone);
                                const appAlert = matching.kind === 'matched'
                                    ? { ...matching.alert, is_stale: response.is_stale, is_offline: response.is_offline }
                                    : null;

                                result = classifyAppFreshness(definition, catalogById, sample, response, appAlert, context.snapshots);
                                if (!result && (matching.kind === 'ambiguous' || matching.kind === 'missing')) {
                                    const recheck = await recheckAfterMissingAlert(definition, context, sample, readSample);
                                    result = classifyAlertSelection(definition, catalogById, sample, matching, recheck, context.snapshots);
                                } else if (!result) {
                                    const startPrecision = normalizeDateTime(sample.sourceStartRaw, { timeZone: definition.timeZone }).precision;
                                    const endPrecision = normalizeDateTime(sample.sourceEndRaw, { timeZone: definition.timeZone }).precision;
                                    let startComparison;
                                    let endComparison;
                                    try {
                                        startComparison = compareDateTime(sample.sourceStartRaw, appAlert.startDate, {
                                            timeZone: definition.timeZone, precision: startPrecision,
                                        });
                                        endComparison = compareDateTime(sample.sourceEndRaw, appAlert.endDate, {
                                            timeZone: definition.timeZone, precision: endPrecision,
                                        });
                                    } catch (error) {
                                        result = classifyTimeComparison(definition, catalogById, sample, appAlert, null, context.snapshots, error.message);
                                    }
                                    if (!result) {
                                        result = classifyTimeComparison(definition, catalogById, sample, appAlert, {
                                            start: startComparison,
                                            end: endComparison,
                                        }, context.snapshots);
                                    }
                                }
                            } catch (error) {
                                result = failedProviderResult(definition, catalogById, 'app-fetch', error.message, {
                                    sample, evidence: context.snapshots,
                                });
                            }
                        }
                    }
                }
            } else if (!result) {
                result = classifySourceReaderResult(definition, catalogById, sourceResult);
            }
        }

        results.push(result);
        await onResult(result, { completed, results });
    }

    return { results, completed };
}

export async function runAfterRosterPreflight(preflight, action) {
    await preflight();
    return action();
}

export function runRosterParityPreflight({ repoRoot = REPO_ROOT, spawnSyncImpl = spawnSync } = {}) {
    const result = spawnSyncImpl('cargo', [
        'test', '--test', 'provider_validation_manifest', '--target-dir', 'target_provider_validation',
    ], {
        cwd: path.join(repoRoot, 'src-tauri'),
        encoding: 'utf8',
        stdio: 'inherit',
        windowsHide: true,
    });
    if (result.error) throw new Error(`Provider roster preflight could not run: ${result.error.message}`);
    if (result.status !== 0) {
        throw new Error(`Provider roster preflight failed with exit code ${result.status ?? 'unknown'}; no provider websites were contacted.`);
    }
}

function summarize(results) {
    const counts = { PASS: 0, FAIL: 0, UNRECOGNIZED: 0, SKIPPED: 0, EXCLUDED: 0 };
    for (const result of results) counts[result.status] += 1;
    return counts;
}

export function createValidationRun({ runId, startedAt, finishedAt, completed, appVersion, buildId, results }) {
    const result = {
        runId,
        startedAt,
        finishedAt,
        completed,
        appVersion: appVersion ?? null,
        buildId: buildId ?? null,
        results,
        summary: summarize(results),
    };
    return result;
}

function createRunId(now = new Date()) {
    const timestamp = now.toISOString().replace(/[:.]/g, '-');
    return `${timestamp}-${randomUUID().slice(0, 8)}`;
}

function placeholderResult(provider, catalogById, reason) {
    if (provider.eligibility === 'excluded') return excludedProviderResult(provider, catalogById);
    return failedProviderResult(provider, catalogById, 'orchestration', reason);
}

export async function runLiveValidation({
    repoRoot = REPO_ROOT,
    manifestLoader = loadProviderManifest,
    preflight = () => runRosterParityPreflight({ repoRoot }),
    appStarter = startDesktopApp,
    appConnector = connectToDesktopWebView,
    sourceBrowserLauncher = launchSourceBrowser,
    now = () => new Date(),
    spawnSyncImpl = spawnSync,
    shouldStop = () => false,
    onProgress = (result) => {
        const suffix = result.status === 'PASS' ? result.appAlert?.message ?? '' : result.reason;
        process.stdout.write(`[${result.status}] ${result.providerName}: ${suffix}\n`);
    },
} = {}) {
    const loaded = await manifestLoader();
    await runAfterRosterPreflight(preflight, async () => {});

    const start = now();
    const runId = createRunId(start);
    const runDirectory = path.join(repoRoot, 'test-results', 'provider-validation', runId);
    await mkdir(runDirectory, { recursive: true });
    const packageMetadata = JSON.parse(await readFile(path.join(repoRoot, 'package.json'), 'utf8'));
    const tauriConfig = JSON.parse(await readFile(path.join(repoRoot, 'src-tauri/tauri.conf.json'), 'utf8'));
    let buildId = null;
    try {
        const result = spawnSyncImpl('git', ['rev-parse', '--short', 'HEAD'], {
            cwd: repoRoot, encoding: 'utf8', windowsHide: true,
        });
        if (result.status === 0) buildId = result.stdout.trim();
    } catch {
        // The report still carries the application version when Git metadata is unavailable.
    }

    let appProcess;
    let appConnection;
    let sourceBrowser;
    let interrupted = false;
    const onInterrupt = () => { interrupted = true; };
    process.once('SIGINT', onInterrupt);
    process.once('SIGTERM', onInterrupt);

    const progressById = new Map(loaded.providers.map((provider) => [
        provider.providerId,
        placeholderResult(provider, loaded.catalogById, 'not reached yet'),
    ]));
    let lastRecord = null;

    const persistProgress = async (completed = false) => {
        const results = loaded.providers.map((provider) => progressById.get(provider.providerId));
        lastRecord = createValidationRun({
            runId,
            startedAt: start.toISOString(),
            finishedAt: now().toISOString(),
            completed,
            appVersion: tauriConfig.version ?? packageMetadata.version,
            buildId,
            results,
        });
        validateValidationRun(lastRecord, loaded.providers.map((provider) => provider.providerId));
        await writeFile(path.join(runDirectory, 'results.json'), `${JSON.stringify(lastRecord, null, 2)}\n`, 'utf8');
        await writeMarkdownReport(runDirectory, lastRecord);
        return lastRecord;
    };

    try {
        await persistProgress(false);
        appProcess = await appStarter({ repoRoot, runDirectory });
        appConnection = await appConnector({ debugPort: appProcess.debugPort, childProcess: appProcess.process });
        const bridge = new TauriAppBridge({ page: appConnection.page, expectedAppDataRoot: appProcess.appDataRoot });
        await bridge.assertIsolatedAppData();

        const readerContextFactory = (definition) => createProviderReaderContext({
            definition,
            runDirectory,
            renderPage: async (url, options) => {
                if (!sourceBrowser) sourceBrowser = await sourceBrowserLauncher({ context: appConnection.browser.contexts()[0] });
                return sourceBrowser.renderPage(url, options);
            },
        });
        const result = await runProviderRoster({
            providers: loaded.providers,
            catalogById: loaded.catalogById,
            bridge,
            runDirectory,
            readerContextFactory,
            now,
            shouldStop: () => interrupted || shouldStop(),
            onResult: async (providerResult) => {
                progressById.set(providerResult.providerId, providerResult);
                await persistProgress(false);
                onProgress(providerResult);
            },
        });
        for (const providerResult of result.results) progressById.set(providerResult.providerId, providerResult);
        await persistProgress(result.completed && !interrupted);
        return { run: lastRecord, runDirectory };
    } catch (error) {
        const failedStartResults = loaded.providers.map((provider) => {
            if (progressById.get(provider.providerId)?.status === 'EXCLUDED') return progressById.get(provider.providerId);
            return failedProviderResult(provider, loaded.catalogById, 'orchestration', `Run could not complete: ${error.message}`);
        });
        for (const providerResult of failedStartResults) progressById.set(providerResult.providerId, providerResult);
        await persistProgress(false);
        return { run: lastRecord, runDirectory, error: error.message };
    } finally {
        process.off('SIGINT', onInterrupt);
        process.off('SIGTERM', onInterrupt);
        if (sourceBrowser) await sourceBrowser.close().catch(() => {});
        if (appConnection?.browser) await appConnection.browser.close().catch(() => {});
        if (appProcess) await appProcess.stop().catch((error) => process.stderr.write(`Tauri cleanup failed: ${error.message}\n`));
    }
}

export async function main(argv = process.argv.slice(2)) {
    if (!argv.includes('--live')) {
        process.stderr.write('Usage: npm run test:provider-validation:live\n');
        return 2;
    }
    try {
        const { run, runDirectory, error } = await runLiveValidation();
        process.stdout.write(`Provider validation ${run.completed ? 'completed' : 'incomplete'}; evidence: ${runDirectory}\n`);
        if (error) process.stderr.write(`${error}\n`);
        return run.summary.FAIL > 0 || run.summary.UNRECOGNIZED > 0 || run.summary.PASS === 0 || !run.completed || error ? 1 : 0;
    } catch (error) {
        process.stderr.write(`Provider validation preflight failed: ${error.message}\n`);
        return 1;
    }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
    process.exitCode = await main();
}
