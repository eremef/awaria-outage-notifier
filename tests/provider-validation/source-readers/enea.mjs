import { JSDOM } from 'jsdom';
import { normalizeDateTime } from '../lib/time.mjs';

const REGION_IDS = Array.from({ length: 32 }, (_, index) => index + 1);
const NOTICE_KINDS = [
    { name: 'planned', route: (regionId) => `index.php?rejon=${regionId}`, heading: 'Planowane wyłączenia' },
    { name: 'failure', route: (regionId) => `index.php?page=awarie&rejon=${regionId}`, heading: 'Awarie' },
];
const STREET_MARKER = /\b(?:ul(?:ica|ice)?\.?|aleja|al\.?|plac|pl\.?)\s+/iu;
const EMPTY_HEADINGS = {
    planned: ['brak planowanych wyłączeń', 'brak wyłączeń', 'wyłączenia w rejonie dystrybucji'],
    failure: ['brak awarii', 'awarie w rejonie dystrybucji'],
};

function clean(value) {
    return String(value ?? '').replace(/[\u00a0\u202f]/g, ' ').replace(/\s+/g, ' ').trim();
}

function makeEvidence(url, snapshot) {
    const actualUrl = snapshot?.requestedUrl ?? url;
    if (snapshot?.savedPath) return { url: actualUrl, snapshotPath: snapshot.savedPath };
    return {
        url: actualUrl,
        missingCopyReason: snapshot?.captureError ?? 'The response copy was not saved by the source reader.',
    };
}

function extractSchedule(markup, visibleText) {
    const visible = clean(visibleText);
    const range = visible.match(/(\d{1,2}\s+[\p{L}]+\s+\d{4}\s*r?\.?)\s*(?:w\s+godz(?:inach)?\.?)?\s*(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})/iu);
    if (range) {
        const date = clean(range[1]);
        return { start: `${date} ${range[2]}`, end: `${date} ${range[3]}` };
    }

    const iso = markup.match(/(\d{4}-\d{2}-\d{2})\s+(\d{1,2}:\d{2})\s*-\s*(\d{4}-\d{2}-\d{2})\s+(\d{1,2}:\d{2})/);
    if (iso) {
        return { start: `${iso[1]} ${iso[2]}`, end: `${iso[3]} ${iso[4]}` };
    }
    return null;
}

function extractLocation(description, area, regionName) {
    const text = clean(description);
    const place = text.match(/^(?:miejscowości?\s+)?([^:]{2,80}):/iu);
    let locality = place ? clean(place[1]) : '';
    if (!locality) {
        const marker = text.match(STREET_MARKER);
        const beforeStreet = marker ? text.slice(0, marker.index) : '';
        const localityLead = clean(beforeStreet)
            .replace(/\b(?:os\.|osiedle|dzielnica|gmina)\b.*$/iu, '')
            .replace(/[,:;\s]+$/u, '');
        if (localityLead && !/^miejscowości?$/iu.test(localityLead)) locality = localityLead;
    }
    if (!locality) {
        locality = clean(area)
            .replace(/^obszar\s+/iu, '')
            .replace(/\s+dzisiaj\b.*$/iu, '')
            .replace(/\s+wczoraj\b.*$/iu, '');
    }
    if (!locality) locality = clean(regionName);

    const marker = text.match(STREET_MARKER);
    if (!marker) return { locality, street: '' };
    let candidate = clean(text.slice(marker.index + marker[0].length));
    candidate = candidate.split(/[,;]\s*(?=(?:ul(?:ica|ice)?\.?|aleja|al\.?|plac|pl\.?)\s*)/iu)[0];
    const streetParts = candidate.split(/\s*,\s*/u).map(clean).filter(Boolean);
    if (streetParts.length > 1 && streetParts.slice(1).some((part) => /^[\p{Lu}]/u.test(part))) {
        candidate = streetParts[0];
    }
    candidate = candidate.replace(/[.\s]+$/u, '');

    // Preserve numeric street names such as "3 Maja" while removing the house number.
    const numericStreet = candidate.match(/^(\d+\s+[\p{L}\p{M}'’\-]+(?:\s+[\p{L}\p{M}'’\-]+)?)\s+\d+[A-Za-z]?\b/u);
    if (numericStreet) return { locality, street: clean(numericStreet[1]) };

    const houseNumber = candidate.search(/\s+\d+[A-Za-z]?(?:\s*[-/]\s*\d+)?\b/u);
    const street = houseNumber >= 0 ? candidate.slice(0, houseNumber) : candidate;
    return { locality, street: clean(street) };
}

function parsePage(html, kind) {
    const document = new JSDOM(html).window.document;
    const h1 = clean(document.querySelector('h1')?.textContent);
    if (h1.toLocaleLowerCase('pl-PL') !== kind.heading.toLocaleLowerCase('pl-PL')) {
        return { kind: 'unreadable', reason: `Expected Enea ${kind.name} heading, received "${h1 || 'none'}".` };
    }

    const cards = [...document.querySelectorAll('div.unpl.block.info')];
    if (cards.length === 0) {
        const headings = [...document.querySelectorAll('h1, h2')].map((item) => clean(item.textContent).toLocaleLowerCase('pl-PL'));
        const validEmpty = headings.some((heading) => EMPTY_HEADINGS[kind.name].some((phrase) => heading.includes(phrase)));
        return validEmpty
            ? { kind: 'empty', notices: [] }
            : { kind: 'unreadable', reason: `Enea ${kind.name} page had no recognized notice cards or empty-list heading.` };
    }

    const notices = [];
    for (const [index, card] of cards.entries()) {
        const area = clean(card.querySelector('h4.title_')?.textContent);
        const description = clean(card.querySelector('p.description')?.textContent);
        const scheduleElement = card.querySelector('p.subtext');
        if (!description || !scheduleElement) {
            return { kind: 'unreadable', reason: `Enea ${kind.name} notice ${index + 1} is missing its description or schedule.` };
        }
        notices.push({ area, description, schedule: extractSchedule(scheduleElement.innerHTML, scheduleElement.textContent) });
    }
    return { kind: 'notices', notices };
}

function failure(reason) {
    return { kind: 'unreadable', reason };
}

export async function readCurrentSample(context) {
    const baseUrl = new URL(context.definition.sourceUrl);
    const errors = [];
    let validPages = 0;

    // Search public regional lists one page at a time and stop at the first complete future notice.
    for (const regionId of REGION_IDS) {
        for (const kind of NOTICE_KINDS) {
            const url = new URL(kind.route(regionId), baseUrl).toString();
            let response;
            try {
                response = await context.fetchSource(url, { headers: { accept: 'text/html' } });
            } catch (error) {
                errors.push(`${url}: ${error.message}`);
                continue;
            }
            if (!response.ok) {
                errors.push(`${url}: HTTP ${response.snapshot?.httpStatus ?? 'request failed'}`);
                continue;
            }

            const parsed = parsePage(response.text, kind);
            if (parsed.kind === 'unreadable') {
                errors.push(`${url}: ${parsed.reason}`);
                continue;
            }
            validPages += 1;
            if (parsed.kind === 'empty') continue;

            for (const notice of parsed.notices) {
                if (!notice.schedule) continue;
                const location = extractLocation(notice.description, notice.area, '');
                if (!location.locality || !location.street) continue;

                let start;
                let end;
                try {
                    start = normalizeDateTime(notice.schedule.start, { timeZone: context.definition.timeZone });
                    end = normalizeDateTime(notice.schedule.end, { timeZone: context.definition.timeZone });
                } catch (error) {
                    return failure(`Enea notice has an unrecognized explicit interval: ${error.message}`);
                }
                if (end.epochMs <= Date.now()) continue;

                const noticeKey = `enea:${regionId}:${kind.name}:${start.instant}:${end.instant}:${notice.description.slice(0, 48)}`;
                return {
                    kind: 'sample',
                    sample: {
                        noticeKey,
                        locality: location.locality,
                        street: location.street,
                        sourceMessage: notice.description,
                        sourceStartRaw: notice.schedule.start,
                        sourceEndRaw: notice.schedule.end,
                        sourceStart: start.instant,
                        sourceEnd: end.instant,
                        sourceEvidence: makeEvidence(url, response.snapshot),
                    },
                };
            }
        }
    }

    if (errors.length > 0) return failure(`Unable to interpret all inspected Enea regional lists: ${errors[0]}`);
    if (validPages === 0) return failure('No Enea regional list could be read.');
    return { kind: 'no-sample', reason: 'No current Enea notice with a locality, street, and explicit future start and end times was found.' };
}
