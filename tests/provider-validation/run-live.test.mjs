import { mkdtemp, readFile, rm, mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runLiveValidation } from './run.mjs';

const temporaryDirectories = [];

async function makeRepository() {
    const repoRoot = await mkdtemp(path.join(os.tmpdir(), 'awaria-provider-live-test-'));
    temporaryDirectories.push(repoRoot);
    await mkdir(path.join(repoRoot, 'src-tauri'), { recursive: true });
    await writeFile(path.join(repoRoot, 'package.json'), JSON.stringify({ version: '1.2.3-test' }));
    await writeFile(path.join(repoRoot, 'src-tauri', 'tauri.conf.json'), JSON.stringify({ version: '1.2.3-test' }));
    return repoRoot;
}

afterEach(async () => {
    await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe('live-run report recovery', () => {
    it('persists incomplete interruption outcomes and the full roster before cleanup', async () => {
        const repoRoot = await makeRepository();
        const appDataRoot = path.join(repoRoot, 'isolated-app-data');
        const providers = [
            { providerId: 'first', eligibility: 'public_list', sourceUrl: 'https://provider.example/first', sourceReader: 'first', timeZone: 'Europe/Warsaw' },
            { providerId: 'second', eligibility: 'public_list', sourceUrl: 'https://provider.example/second', sourceReader: 'second', timeZone: 'Europe/Warsaw' },
            { providerId: 'excluded', eligibility: 'excluded', exclusionReason: 'Requires a supplied address.' },
        ];
        const stop = vi.fn(async () => {});
        const close = vi.fn(async () => {});

        const { run, runDirectory } = await runLiveValidation({
            repoRoot,
            manifestLoader: async () => ({ providers, catalogById: new Map() }),
            preflight: async () => {},
            appStarter: async () => ({ debugPort: 9222, process: {}, appDataRoot, stop }),
            appConnector: async () => ({
                page: { evaluate: async () => appDataRoot },
                browser: { contexts: () => [{}], close },
            }),
            shouldStop: () => true,
            spawnSyncImpl: () => ({ status: 0, stdout: 'fixture-build\n' }),
            onProgress: () => {},
        });

        const results = JSON.parse(await readFile(path.join(runDirectory, 'results.json'), 'utf8'));
        const report = await readFile(path.join(runDirectory, 'report.md'), 'utf8');

        expect(run.completed).toBe(false);
        expect(results.completed).toBe(false);
        expect(results.results.map((result) => result.providerId)).toEqual(['first', 'second', 'excluded']);
        expect(results.results.map((result) => result.status)).toEqual(['FAIL', 'FAIL', 'EXCLUDED']);
        expect(results.results.slice(0, 2).every((result) => result.reason === 'Run interrupted before this provider could be validated.')).toBe(true);
        expect(report).toContain('**Status**: INCOMPLETE');
        expect(report.match(/Run interrupted before this provider could be validated\./g)).toHaveLength(2);
        expect(stop).toHaveBeenCalledOnce();
        expect(close).toHaveBeenCalledOnce();
    });

    it('reports startup failures as FAIL instead of reserving SKIPPED for missing notices', async () => {
        const repoRoot = await makeRepository();
        const providers = [
            { providerId: 'first', eligibility: 'public_list', sourceUrl: 'https://provider.example/first', sourceReader: 'first', timeZone: 'Europe/Warsaw' },
            { providerId: 'excluded', eligibility: 'excluded', exclusionReason: 'Requires a supplied address.' },
        ];

        const { run, runDirectory } = await runLiveValidation({
            repoRoot,
            manifestLoader: async () => ({ providers, catalogById: new Map() }),
            preflight: async () => {},
            appStarter: async () => { throw new Error('desktop startup failed'); },
            spawnSyncImpl: () => ({ status: 0, stdout: 'fixture-build\n' }),
            onProgress: () => {},
        });

        const results = JSON.parse(await readFile(path.join(runDirectory, 'results.json'), 'utf8'));
        const report = await readFile(path.join(runDirectory, 'report.md'), 'utf8');
        expect(run.completed).toBe(false);
        expect(results.results.map((result) => result.status)).toEqual(['FAIL', 'EXCLUDED']);
        expect(results.results[0]).toMatchObject({ stage: 'orchestration', reason: 'Run could not complete: desktop startup failed' });
        expect(report).toContain('**Status**: INCOMPLETE');
    });
});
