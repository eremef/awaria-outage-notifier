import { spawnSync as nodeSpawnSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { getRepositoryRoot } from './source-reader.mjs';

const BEGIN = '__AWARIA_PROVIDER_VALIDATION_PDF_BEGIN__';
const END = '__AWARIA_PROVIDER_VALIDATION_PDF_END__';

export async function extractPdfText(bytes, {
    runDirectory,
    providerId,
    sourcePath,
    repoRoot = getRepositoryRoot(),
    spawnSyncImpl = nodeSpawnSync,
} = {}) {
    if (!(Buffer.isBuffer(bytes) || bytes instanceof Uint8Array)) {
        throw new TypeError('PDF bytes must be a Buffer or Uint8Array');
    }
    if (typeof runDirectory !== 'string' || !path.isAbsolute(runDirectory)) {
        throw new TypeError('runDirectory must be an absolute path');
    }
    if (typeof providerId !== 'string' || !/^[a-z0-9_]+$/.test(providerId)) {
        throw new TypeError('providerId must be a lowercase serialized source ID');
    }

    const inputPath = sourcePath
        ? path.resolve(runDirectory, sourcePath)
        : path.join(runDirectory, 'pdf-work', `${providerId}-${randomUUID()}.pdf`);
    const relative = path.relative(path.resolve(runDirectory), inputPath);
    if (relative.startsWith('..') || path.isAbsolute(relative)) {
        throw new Error('PDF input path must stay inside the per-run evidence directory');
    }
    await mkdir(path.dirname(inputPath), { recursive: true });
    if (!sourcePath) await writeFile(inputPath, Buffer.from(bytes));

    const result = spawnSyncImpl('cargo', [
        'test', '--test', 'provider_validation_pdf_text', '--features', 'provider-validation',
        '--target-dir', 'target_provider_validation', '--', '--nocapture',
    ], {
        cwd: path.join(repoRoot, 'src-tauri'),
        env: { ...process.env, AWARIA_PROVIDER_VALIDATION_PDF_PATH: inputPath },
        encoding: 'utf8',
        maxBuffer: 16 * 1024 * 1024,
        timeout: 120_000,
        windowsHide: true,
    });

    if (result.error) throw new Error(`PDF text helper could not run: ${result.error.message}`);
    if (result.status !== 0) {
        const detail = String(result.stderr ?? result.stdout ?? '').slice(-4000);
        throw new Error(`PDF text helper failed for ${providerId}: ${detail}`);
    }

    const output = String(result.stdout ?? '');
    const start = output.indexOf(`${BEGIN}\n`);
    const end = output.lastIndexOf(END);
    if (start < 0 || end < start) {
        throw new Error(`PDF text helper returned no extraction payload for ${providerId}`);
    }
    const text = output.slice(start + BEGIN.length + 1, end).trim();
    if (!text) throw new Error(`PDF for ${providerId} contains no extractable text`);
    return text;
}
