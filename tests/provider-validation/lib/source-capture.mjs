import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

function fileExtension(contentType) {
    const mime = String(contentType ?? '').toLowerCase();
    if (mime.includes('html')) return '.html';
    if (mime.includes('json')) return '.json';
    if (mime.includes('xml') || mime.includes('rss')) return '.xml';
    if (mime.includes('pdf')) return '.pdf';
    return '.bin';
}

export async function saveSourceResponse({ runDirectory, providerId, index, bytes, contentType, saveCapture = true }) {
    if (!saveCapture) return { savedPath: null, sha256: null, captureError: null };
    const body = Buffer.from(bytes);
    const sha256 = createHash('sha256').update(body).digest('hex');
    const relative = path.join('sources', providerId, `${String(index).padStart(3, '0')}-${sha256.slice(0, 12)}${fileExtension(contentType)}`);
    const absolute = path.join(runDirectory, relative);
    try {
        await mkdir(path.dirname(absolute), { recursive: true });
        await writeFile(absolute, body, { flag: 'wx' }).catch(async (error) => {
            if (error.code !== 'EEXIST') throw error;
            await writeFile(absolute, body);
        });
        return { savedPath: relative.replaceAll(path.sep, '/'), sha256, captureError: null };
    } catch (error) {
        return { savedPath: null, sha256: null, captureError: error.message };
    }
}

export function makeSourceEvidence(snapshot) {
    if (!snapshot || typeof snapshot.requestedUrl !== 'string') {
        throw new TypeError('source snapshot must include requestedUrl');
    }
    const evidence = {
        url: snapshot.requestedUrl,
        retrievedAt: snapshot.retrievedAt ?? null,
    };
    if (snapshot.savedPath) {
        evidence.snapshotPath = snapshot.savedPath;
        evidence.sha256 = snapshot.sha256;
    } else {
        evidence.missingCopyReason = snapshot.captureError ?? 'Source body was not saved.';
    }
    return evidence;
}
