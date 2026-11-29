import { JSDOM } from 'jsdom';
import { normalizeDateTime } from '../lib/time.mjs';

const STATES = ['active', 'planned'];
const STREET_MARKER = /\b(?:ul(?:ica)?\.?|aleja|al\.?|plac|pl\.?|os(?:iedle)?\.?)\s*/iu;

function clean(value) {
    return String(value ?? '').replace(/[\u00a0\u202f]/g, ' ').replace(/\s+/g, ' ').trim();
}

function makeEvidence(url, snapshot) {
    const actualUrl = snapshot?.requestedUrl ?? url;
    if (snapshot?.savedPath) return { url: actualUrl, snapshotPath: snapshot.savedPath };
    return {
        url: actualUrl,
        missingCopyReason: snapshot?.captureError ?? 'The rendered source copy was not saved by the source reader.',
    };
}

function extractStreet(area) {
    const text = clean(area);
    const marker = text.match(STREET_MARKER);
    if (!marker) return '';
    let street = clean(text.slice(marker.index + marker[0].length));
    street = street.split(/[;,]\s*(?=(?:ul(?:ica)?\.?|aleja|al\.?|plac|pl\.?)\s*)/iu)[0];
    const commaParts = street.split(/\s*,\s*/u).map(clean).filter(Boolean);
    if (commaParts.length > 1 && commaParts.slice(1).some((part) => /^[\p{L}]/u.test(part))) {
        street = commaParts[0];
    }
    street = street.replace(/[.\s]+$/u, '');

    // Preserve number-leading street names such as "31-go Stycznia".
    const numericStreet = street.match(/^(\d+[-\s][\p{L}\p{M}'’\-]+(?:\s+[\p{L}\p{M}'’\-]+)?)\s+\d+[A-Za-z]?\b/u);
    if (numericStreet) return clean(numericStreet[1]);
    const houseNumber = street.search(/\s+\d+[A-Za-z]?(?:\s*[-/]\s*\d+)?\b/u);
    if (houseNumber >= 0) street = street.slice(0, houseNumber);
    return clean(street);
}

function parseRows(html, state) {
    const document = new JSDOM(html).window.document;
    const rows = [...document.querySelectorAll('table tr')];
    if (rows.length === 0) {
        const pageText = clean(document.body?.textContent).toLocaleLowerCase('pl-PL');
        const expectedEmpty = state === 'active'
            ? pageText.includes('brak trwających') || pageText.includes('brak przerw')
            : pageText.includes('brak planowanych');
        return expectedEmpty
            ? { kind: 'empty', notices: [] }
            : { kind: 'unreadable', reason: `PSG ${state} page has no outage table or recognized empty-list message.` };
    }

    const notices = [];
    for (const row of rows) {
        const cells = [...row.querySelectorAll('td')].map((cell) => clean(cell.textContent));
        if (cells.length < 7) continue;
        const city = cells[1];
        const area = cells[2];
        if (!city || /miejscowość/i.test(city) || /obszar/i.test(area)) continue;
        if (cells.some((text) => /brak trwających przerw|brak przerw/i.test(text))) continue;

        const status = cells.length >= 8 ? cells[7] : cells.at(-1);
        if (/zakończona|zakonczona/i.test(status)) continue;
        notices.push({
            city,
            area,
            start: cells[3],
            end: cells[4],
            reason: cells[5],
            outageType: cells[6],
            status,
        });
    }
    return { kind: 'notices', notices };
}

function cleanDate(value) {
    return clean(value)
        .replace(/\b(?:godz(?:ina|iny)?\.?)\s*/giu, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function sourceMessage(notice) {
    return [notice.city, notice.area, notice.start, notice.end, notice.reason, notice.outageType, notice.status]
        .filter(Boolean)
        .join(' | ');
}

export async function readCurrentSample(context) {
    const pageUrl = context.definition.sourceUrl;
    const errors = [];
    let validStates = 0;
    let normalizationError = null;

    for (const state of STATES) {
        let page;
        try {
            page = await context.renderPage(pageUrl, { state });
        } catch (error) {
            errors.push(`${state}: ${error.message}`);
            continue;
        }
        if (page.status != null && (page.status < 200 || page.status >= 400)) {
            errors.push(`${state}: HTTP ${page.status}`);
            continue;
        }

        const parsed = parseRows(page.html ?? '', state);
        if (parsed.kind === 'unreadable') {
            errors.push(`${state}: ${parsed.reason}`);
            continue;
        }
        validStates += 1;
        if (parsed.kind === 'empty') continue;

        for (const [index, notice] of parsed.notices.entries()) {
            const street = extractStreet(notice.area);
            if (!notice.city || !street || !notice.start || !notice.end) continue;

            const sourceStartRaw = cleanDate(notice.start);
            const sourceEndRaw = cleanDate(notice.end);
            let start;
            let end;
            try {
                start = normalizeDateTime(sourceStartRaw, { timeZone: context.definition.timeZone });
                end = normalizeDateTime(sourceEndRaw, { timeZone: context.definition.timeZone });
            } catch (error) {
                normalizationError = error;
                continue;
            }
            if (end.epochMs <= Date.now()) continue;

            return {
                kind: 'sample',
                sample: {
                    noticeKey: `psg:${state}:${start.instant}:${end.instant}:${index}:${street}`,
                    locality: notice.city,
                    street,
                    sourceMessage: sourceMessage(notice),
                    sourceStartRaw,
                    sourceEndRaw,
                    sourceStart: start.instant,
                    sourceEnd: end.instant,
                    sourceEvidence: makeEvidence(pageUrl, page.snapshot),
                },
            };
        }
    }

    if (errors.length > 0) return { kind: 'unreadable', reason: `Unable to interpret both PSG outage-list states: ${errors[0]}` };
    if (validStates === 0) return { kind: 'unreadable', reason: 'Neither PSG active nor planned outage list could be interpreted.' };
    if (normalizationError) return { kind: 'unreadable', reason: `PSG notice has an unsupported explicit interval: ${normalizationError.message}` };
    return { kind: 'no-sample', reason: 'PSG has no current active or planned notice with a locality, street, and explicit start and end times.' };
}
