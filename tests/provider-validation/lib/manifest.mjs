import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const DEFAULT_MANIFEST_PATH = path.join(REPO_ROOT, 'tests/provider-validation/providers.json');
const DEFAULT_CATALOG_PATH = path.join(REPO_ROOT, 'providers/catalog.json');

function catalogIds(catalogProviders) {
    if (!Array.isArray(catalogProviders)) {
        throw new TypeError('catalog providers must be an array');
    }

    return catalogProviders.map((entry) => {
        const id = typeof entry === 'string' ? entry : entry?.id;
        if (typeof id !== 'string' || id.trim() === '') {
            throw new TypeError('every catalog entry must have a non-empty provider ID');
        }
        return id;
    });
}

function validateHttpUrl(value, providerId) {
    if (typeof value !== 'string' || value.trim() === '') {
        throw new Error(`${providerId}: sourceUrl is required for public-list providers`);
    }

    let url;
    try {
        url = new URL(value);
    } catch {
        throw new Error(`${providerId}: sourceUrl must be an absolute HTTP or HTTPS URL`);
    }

    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
        throw new Error(`${providerId}: sourceUrl must be an HTTP or HTTPS URL without credentials`);
    }
}

function validateReaderPath(value, providerId) {
    if (typeof value !== 'string' || value.trim() === '') {
        throw new Error(`${providerId}: sourceReader is required for public-list providers`);
    }

    const normalized = value.replaceAll('\\', '/');
    if (path.posix.isAbsolute(normalized)
        || normalized.split('/').includes('..')
        || !normalized.startsWith('./source-readers/')
        || !normalized.endsWith('.mjs')) {
        throw new Error(`${providerId}: sourceReader must be a relative .mjs under ./source-readers/`);
    }
}

function validateTimeZone(value, providerId) {
    if (value == null || value === '') return;
    if (typeof value !== 'string') {
        throw new Error(`${providerId}: timeZone must be a time-zone name`);
    }
    try {
        new Intl.DateTimeFormat('en', { timeZone: value }).format(0);
    } catch {
        throw new Error(`${providerId}: timeZone is not a supported time-zone name`);
    }
}

/**
 * Validate the test-only source eligibility manifest against the catalog inventory.
 * The returned entries follow catalog order so reports stay stable when a manifest is edited.
 */
export function validateProviderManifest(manifest, catalogProviders) {
    if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
        throw new TypeError('provider manifest must be an object');
    }
    if (manifest.schemaVersion !== 1) {
        throw new Error('provider manifest schemaVersion must be 1');
    }
    if (!Array.isArray(manifest.providers)) {
        throw new TypeError('provider manifest providers must be an array');
    }

    const expectedIds = catalogIds(catalogProviders);
    if (new Set(expectedIds).size !== expectedIds.length) {
        throw new Error('catalog contains duplicate provider IDs');
    }

    const definitions = new Map();
    for (const entry of manifest.providers) {
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
            throw new TypeError('each provider manifest entry must be an object');
        }
        const providerId = entry.providerId;
        if (typeof providerId !== 'string' || providerId.trim() === '') {
            throw new Error('every provider manifest entry must have a non-empty providerId');
        }
        if (definitions.has(providerId)) {
            throw new Error(`duplicate providerId in manifest: ${providerId}`);
        }
        if (!['public-list', 'excluded'].includes(entry.eligibility)) {
            throw new Error(`${providerId}: eligibility must be public-list or excluded`);
        }

        if (entry.eligibility === 'public-list') {
            validateHttpUrl(entry.sourceUrl, providerId);
            validateReaderPath(entry.sourceReader, providerId);
            validateTimeZone(entry.timeZone, providerId);
        } else {
            if (typeof entry.exclusionReason !== 'string' || entry.exclusionReason.trim() === '') {
                throw new Error(`${providerId}: exclusionReason is required for excluded providers`);
            }
            if (entry.sourceUrl != null || entry.sourceReader != null) {
                throw new Error(`${providerId}: excluded providers must not define sourceUrl or sourceReader`);
            }
        }

        definitions.set(providerId, { ...entry });
    }

    const missingIds = expectedIds.filter((providerId) => !definitions.has(providerId));
    const unknownIds = [...definitions.keys()].filter((providerId) => !expectedIds.includes(providerId));
    if (missingIds.length || unknownIds.length) {
        const parts = [];
        if (missingIds.length) parts.push(`missing provider IDs: ${missingIds.join(', ')}`);
        if (unknownIds.length) parts.push(`unknown provider IDs: ${unknownIds.join(', ')}`);
        throw new Error(`provider manifest does not match the catalog (${parts.join('; ')})`);
    }

    return expectedIds.map((providerId) => definitions.get(providerId));
}

export async function loadProviderManifest({
    manifestPath = DEFAULT_MANIFEST_PATH,
    catalogPath = DEFAULT_CATALOG_PATH,
} = {}) {
    const [manifestText, catalogText] = await Promise.all([
        readFile(manifestPath, 'utf8'),
        readFile(catalogPath, 'utf8'),
    ]);
    const manifest = JSON.parse(manifestText);
    const catalog = JSON.parse(catalogText);
    const providers = validateProviderManifest(manifest, catalog.providers);
    const manifestDirectory = path.dirname(path.resolve(manifestPath));
    for (const provider of providers) {
        if (provider.eligibility !== 'public-list') continue;
        const readerPath = path.resolve(manifestDirectory, provider.sourceReader);
        try {
            await access(readerPath);
        } catch {
            throw new Error(`${provider.providerId}: sourceReader file does not exist: ${provider.sourceReader}`);
        }
    }
    const catalogById = new Map(catalog.providers.map((provider) => [provider.id, provider]));

    return {
        manifest,
        providers,
        catalogById,
        manifestPath: path.resolve(manifestPath),
        catalogPath: path.resolve(catalogPath),
    };
}
