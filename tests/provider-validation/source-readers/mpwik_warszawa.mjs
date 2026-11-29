import { createHash } from 'node:crypto';
import { JSDOM } from 'jsdom';
import { normalizeDateTime } from '../lib/time.mjs';
import { fetchWaterSource, extractIntervalFromText } from './water-common.mjs';

export const readerConfig = {
    providerId: 'mpwik_warszawa',
    locality: 'Warszawa',
    format: 'html',
    renderFallback: true,
    additionalSources: [
        { url: 'https://www.mpwik.com.pl/view/awarie', format: 'html' },
    ],
};

function visibleText(node) {
    return String(node?.textContent ?? '').replace(/[\u00a0\u202f]/g, ' ').replace(/\s+/g, ' ').trim();
}

function noticeFromRow(context, source, section, row, snapshot) {
    const cells = [...row.querySelectorAll(':scope > td')];
    if (cells.length < 3) return null;

    const sectionName = visibleText(section.querySelector('h1,h2,h3,h4,h5') ?? section);
    if (!/^Warszawa(?:\s|$)/iu.test(sectionName)) return null;

    const interval = extractIntervalFromText(visibleText(row));
    if (!interval) return null;
    const street = visibleText(cells[0]).replace(/pokaż na mapie[\s\S]*$/iu, '').trim();
    if (!street) return null;

    let start;
    let end;
    try {
        start = normalizeDateTime(interval.startRaw, { timeZone: context.definition.timeZone || 'Europe/Warsaw' });
        end = normalizeDateTime(interval.endRaw, { timeZone: context.definition.timeZone || 'Europe/Warsaw' });
    } catch {
        return null;
    }
    if (end.epochMs <= Date.now()) return null;

    const message = `${sectionName}: ${visibleText(row)}`;
    const identity = row.querySelector('[onclick]')?.getAttribute('onclick') ?? '';
    const noticeKey = createHash('sha256').update(`${readerConfig.providerId}\n${identity || message}`).digest('hex');
    return {
        noticeKey,
        locality: readerConfig.locality,
        localityIsProviderScoped: true,
        street,
        sourceMessage: message,
        sourceStartRaw: interval.startRaw,
        sourceEndRaw: interval.endRaw,
        sourceStart: start.instant,
        sourceEnd: end.instant,
        sourceEvidence: {
            url: snapshot?.requestedUrl ?? source.url,
            ...(snapshot?.savedPath
                ? { snapshotPath: snapshot.savedPath }
                : { missingCopyReason: snapshot?.captureError ?? 'Source response copy was unavailable.' }),
        },
    };
}

export async function readCurrentSample(context) {
    const sources = [
        { url: context.definition.sourceUrl, format: 'html' },
        ...readerConfig.additionalSources,
    ].filter((source) => source.url);
    const failed = [];
    let foundWarsawTable = false;

    for (const source of sources) {
        let response;
        try {
            response = await fetchWaterSource(context, source, readerConfig);
        } catch (error) {
            failed.push(`${source.url}: ${error.message}`);
            continue;
        }
        if (!response.ok) {
            failed.push(`${source.url}: HTTP ${response.snapshot?.httpStatus ?? 'error'}`);
            continue;
        }

        const document = new JSDOM(response.text).window.document;
        for (const section of document.querySelectorAll('.dzielnica')) {
            const name = visibleText(section.querySelector('h1,h2,h3,h4,h5') ?? section);
            if (!/^Warszawa(?:\s|$)/iu.test(name)) continue;
            const tables = [...section.querySelectorAll('table')];
            if (tables.length) foundWarsawTable = true;
            for (const table of tables) {
                for (const row of table.querySelectorAll('tr')) {
                    const sample = noticeFromRow(context, source, section, row, response.snapshot);
                    if (sample) return { kind: 'sample', sample };
                }
            }
        }
    }

    if (failed.length) {
        return { kind: 'unreadable', reason: `One or more official MPWiK Warszawa outage pages could not be loaded: ${failed.join('; ')}` };
    }
    if (!foundWarsawTable) {
        return { kind: 'unreadable', reason: 'MPWiK Warszawa pages no longer contain the expected Warsaw outage tables.' };
    }
    return { kind: 'no-sample', reason: 'MPWiK Warszawa has no current Warsaw row with an explicit start/end interval and an affected street.' };
}

