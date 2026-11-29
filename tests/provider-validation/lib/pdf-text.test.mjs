import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { extractPdfText } from './pdf-text.mjs';

const temporaryDirectories = [];

async function makeRunDirectory() {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'awaria-pdf-reader-'));
    temporaryDirectories.push(directory);
    return directory;
}

afterEach(async () => {
    await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe('test-only PDF text extraction bridge', () => {
    it('passes the saved public PDF to the existing Rust pdf-extract dependency', async () => {
        const runDirectory = await makeRunDirectory();
        await writeFile(path.join(runDirectory, 'notice.pdf'), Buffer.from('%PDF-fixture'));
        const spawnSyncImpl = vi.fn(() => ({
            status: 0,
            stdout: 'running 1 test\n__AWARIA_PROVIDER_VALIDATION_PDF_BEGIN__\nUl Marszalkowska 25.11.2026 09:00-12:00\n__AWARIA_PROVIDER_VALIDATION_PDF_END__\ntest result: ok',
            stderr: '',
        }));

        const text = await extractPdfText(Buffer.from('%PDF-fixture'), {
            runDirectory,
            providerId: 'mpec_kielce',
            sourcePath: 'notice.pdf',
            repoRoot: 'F:/apps/awaria',
            spawnSyncImpl,
        });

        expect(text).toContain('Marszalkowska');
        expect(spawnSyncImpl.mock.calls[0][0]).toBe('cargo');
        expect(spawnSyncImpl.mock.calls[0][1]).toContain('provider-validation');
        expect(spawnSyncImpl.mock.calls[0][2].env.AWARIA_PROVIDER_VALIDATION_PDF_PATH)
            .toBe(path.join(runDirectory, 'notice.pdf'));
    });

    it('rejects a PDF input outside the per-run evidence directory', async () => {
        await expect(extractPdfText(Buffer.from('%PDF'), {
            runDirectory: await makeRunDirectory(),
            providerId: 'mpec_kielce',
            sourcePath: '..\\outside.pdf',
        })).rejects.toThrow(/inside the per-run evidence directory/i);
    });
});
