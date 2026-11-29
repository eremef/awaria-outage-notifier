import { createHash } from 'node:crypto';
import { JSDOM } from 'jsdom';
import { normalizeDateTime } from '../lib/time.mjs';

const OUTAGE_WORDS = /awari|przerw|wyłączen|wyłącze|wstrzym|brak wody|dostaw.{0,12}wod|prace planow|komunikat/i;
const EMPTY_WORDS = /brak (?:aktualnych )?(?:awarii|przerw|wyłączeń|komunikatów)|bez awarii|nie znaleziono wiadomości|nie występują awarie/i;
const NON_NOTICE_LINK_WORDS = /cennik|taryf|laborator|wodomierz|zgł|zgl|formular|kontakt|regulamin|rekrut|praca|newsletter/i;
const RECORD_SELECTOR = [
    'article', 'tr', 'li', 'section', 'a[href]', '.notice', '.awaria', '.przerwa', '.komunikat',
    '.event', '.entry', '.post', '.item', '.listing-item', '.accordion-item',
    '[class*="awaria"]', '[class*="przerw"]', '[class*="wyłąc"]', '[class*="komunikat"]',
].join(', ');
const STREET_MARKER_PREFIX = String.raw`(?:ulica|ulicy|ulicę|ul\.?(?=\s)|aleja|alei|al\.?(?=\s)|plac|pl\.?(?=\s)|osiedle|os\.?(?=\s)|rondo)`;

const DATE = String.raw`(?:\d{4}-\d{2}-\d{2}|\d{1,2}[./-]\d{1,2}[./-]\d{4}|\d{1,2}\s+[\p{L}]+\s+\d{4})`;
const TIME = String.raw`\d{1,2}[:.]\d{2}(?::\d{2})?`;
const DATE_TIME_RE = new RegExp(
    String.raw`(?:\d{4}-\d{2}-\d{2}[T ]\d{1,2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:\d{2})?|(?:\d{1,2}[./-]\d{1,2}[./-]\d{4}|\d{1,2}\s+[\p{L}]+\s+\d{4})(?:\s*r\.?)?\s*(?:,\s*)?(?:(?:w\s+)?godz(?:ina|iny|inach)?\.?\s*)?\d{1,2}[:.]\d{2}(?::\d{2})?)`,
    'giu',
);
const SAME_DAY_RANGE_RE = new RegExp(
    String.raw`(${DATE})(?:\s*r\.?)?[^\d]{0,120}(${TIME})\s*(?:[-–—]|\bdo\b)[^\d]{0,80}(?:(${DATE})[^\d]{0,32})?(${TIME})`,
    'iu',
);
const LABELED_TIME_RANGE_RE = new RegExp(
    String.raw`(?:godzina\s+od|godz(?:ina|iny)?\.?\s*od|od\s+godz(?:iny)?\.?)\s*:?\s*(${TIME})[\s\S]{0,240}?\bdo\b\s*:?\s*(?:(${DATE})(?:\s*r\.?)?\s*)?(?:godz(?:ina|iny)?\.?\s*)?(${TIME})`,
    'iu',
);

const normalizeText = (value) => String(value ?? '')
    .replace(/[\u00a0\u202f]/g, ' ')
    .replace(/(\d{4}-\d{2})-\s+(\d{2})/g, '$1-$2')
    .replace(/\s+/g, ' ')
    .trim();

function visibleText(value) {
    if (typeof value !== 'string') return '';
    try {
        const document = new JSDOM(value).window.document;
        document.querySelectorAll('script,style,noscript').forEach((node) => node.remove());
        return normalizeText(document.body?.textContent ?? document.documentElement?.textContent ?? value);
    } catch {
        return normalizeText(value.replace(/<[^>]*>/g, ' '));
    }
}

function valueText(value) {
    if (typeof value === 'string') return visibleText(value);
    if (typeof value === 'number') return String(value);
    if (value && typeof value === 'object' && !Array.isArray(value)) {
        if (typeof value.rendered === 'string') return visibleText(value.rendered);
        if (typeof value.text === 'string') return visibleText(value.text);
    }
    return '';
}

function objectValue(record, names) {
    if (!record || typeof record !== 'object' || Array.isArray(record)) return '';
    const wanted = new Set(names.map((name) => name.toLowerCase()));
    for (const [key, value] of Object.entries(record)) {
        if (wanted.has(key.toLowerCase())) {
            const text = valueText(value);
            if (text) return text;
        }
    }
    return '';
}

function firstObjectValue(record, names) {
    for (const name of names) {
        const value = objectValue(record, [name]);
        if (value) return value;
    }
    return '';
}

function extractStructuredInterval(record) {
    const startDate = firstObjectValue(record, ['startDate', 'start_date', 'date_start', 'data_start', 'start']);
    const endDate = firstObjectValue(record, ['endDate', 'end_date', 'date_end', 'data_end', 'end']);
    const startTime = firstObjectValue(record, ['startTime', 'start_time', 'time_start', 'godzina_od']);
    const endTime = firstObjectValue(record, ['endTime', 'end_time', 'time_end', 'godzina_do']);
    const combined = firstObjectValue(record, ['dateTime', 'date_time', 'period', 'interval', 'date', 'time']);

    const combine = (date, time) => {
        if (!date) return '';
        DATE_TIME_RE.lastIndex = 0;
        if (DATE_TIME_RE.test(date)) {
            DATE_TIME_RE.lastIndex = 0;
            return date;
        }
        return time ? `${date} ${time}` : '';
    };
    const startRaw = combine(startDate, startTime);
    const endRaw = combine(endDate, endTime);
    if (startRaw && endRaw) return { startRaw, endRaw };
    if (combined) return extractIntervalFromText(combined);
    return null;
}

export function extractIntervalFromText(value) {
    const text = normalizeText(value);
    const range = text.match(SAME_DAY_RANGE_RE);
    if (range) {
        const startDate = normalizeText(range[1]).replace(/\s*r\.?$/iu, '');
        const endDate = normalizeText(range[3] || range[1]).replace(/\s*r\.?$/iu, '');
        return { startRaw: `${startDate} ${range[2]}`, endRaw: `${endDate} ${range[4]}` };
    }

    const labeledRange = text.match(LABELED_TIME_RANGE_RE);
    if (labeledRange) {
        const rangeStart = text.indexOf(labeledRange[0]);
        const priorDates = [...text.matchAll(new RegExp(DATE, 'giu'))]
            .filter((date) => date.index < rangeStart);
        const startDateMatch = priorDates.at(-1);
        if (startDateMatch) {
            const partialNumericDate = /(?<!\d)\d{1,2}[./]\d{1,2}(?![./]\d{4})/gu;
            const priorPartialDate = [...text.matchAll(partialNumericDate)]
                .some((date) => date.index > startDateMatch.index && date.index < rangeStart);
            if (!priorPartialDate) {
                const startDate = normalizeText(startDateMatch[0]).replace(/\s*r\.?$/iu, '');
                const endDate = normalizeText(labeledRange[2] || startDate).replace(/\s*r\.?$/iu, '');
                return { startRaw: `${startDate} ${labeledRange[1]}`, endRaw: `${endDate} ${labeledRange[3]}` };
            }
        }
    }

    DATE_TIME_RE.lastIndex = 0;
    const values = text.match(DATE_TIME_RE) ?? [];
    DATE_TIME_RE.lastIndex = 0;
    if (values.length >= 2) return { startRaw: normalizeText(values[0]), endRaw: normalizeText(values[1]) };
    return null;
}

function htmlRecords(text, selector = RECORD_SELECTOR, requestedUrl = '') {
    let document;
    try {
        document = new JSDOM(text).window.document;
    } catch {
        return [];
    }
    const recordsBySignature = new Map();
    const documentTitle = normalizeText(document.title ?? '');
    const outagePageTitle = OUTAGE_WORDS.test(documentTitle) && extractIntervalFromText(documentTitle)
        ? documentTitle
        : '';
    for (const node of document.querySelectorAll(selector)) {
        if (node.closest('nav, header, footer')) continue;
        if (node.matches('section') && node.querySelectorAll('article, tr, li, a[href], .notice, .awaria, .przerwa, .komunikat, .event, .entry, .post, .item, .listing-item, .accordion-item').length > 1) {
            continue;
        }
        const nodeText = normalizeText(node.textContent);
        const nestedLinks = node.querySelectorAll('a[href]');
        const link = node.matches('a[href]')
            ? node.getAttribute('href')
            : node.getAttribute('data-url') ?? (requestedUrl || (nestedLinks.length === 1 ? nestedLinks[0].getAttribute('href') : ''));
        const metadata = ['data-status', 'data-type'].map((key) => node.getAttribute(key)).filter(Boolean).join(' ');
        const titleContext = outagePageTitle && nodeText.length >= 80 && OUTAGE_WORDS.test(nodeText)
            ? outagePageTitle
            : '';
        const recordText = normalizeText([titleContext, nodeText, metadata].filter(Boolean).join(' '));
        const signature = link || recordText;
        if ((recordText.length < 12 && !link) || recordText.length > 8000) continue;
        const previous = recordsBySignature.get(signature);
        if (previous && previous.text.length >= recordText.length) continue;
        recordsBySignature.set(signature, {
            text: recordText,
            record: null,
            url: link,
        });
    }
    const records = [...recordsBySignature.values()];
    const bodyText = normalizeText(document.body?.textContent ?? '');
    if (!records.length && bodyText) records.push({ text: bodyText, record: null, url: '' });
    return records;
}

function rssRecords(text) {
    const document = new JSDOM(text, { contentType: 'text/xml' }).window.document;
    const parserError = document.querySelector('parsererror');
    if (parserError) {
        throw new Error(`Malformed XML/RSS feed: ${normalizeText(parserError.textContent)}`);
    }
    return [...document.querySelectorAll('item, entry, artykul, article, record, rekord, news, komunikat')].map((node) => {
        const record = {};
        for (const child of node.children) {
            if (child.localName) record[child.localName.toLowerCase()] = child.textContent ?? '';
        }
        const linkNode = node.querySelector('link');
        const url = linkNode?.getAttribute('href') || linkNode?.textContent?.trim() || '';
        return { text: visibleText(node.textContent ?? ''), record, url };
    }).filter((record) => record.text);
}

function jsonRecords(value) {
    if (Array.isArray(value)) return value.flatMap(jsonRecords);
    if (!value || typeof value !== 'object') return [];

    const containers = new Set(['events', 'failures', 'posts', 'items', 'results', 'data', 'notices']);
    const containerEntries = Object.entries(value).filter(([key]) => containers.has(key.toLowerCase()));
    if (containerEntries.length) return containerEntries.flatMap(([, child]) => jsonRecords(child));

    const meaningfulKeys = new Set([
        'title', 'description', 'content', 'message', 'location', 'street', 'ulica',
        'data_start', 'date_start', 'start_date', 'startdate', 'date', 'event_type',
    ]);
    if (Object.keys(value).some((key) => meaningfulKeys.has(key.toLowerCase()))) {
        const textParts = [];
        for (const [key, item] of Object.entries(value)) {
            if (/^(id|guid|link|url|slug|author|status|categories|class_list|_links)$/iu.test(key)) continue;
            const text = valueText(item);
            if (text) textParts.push(text);
        }
        return [{
            text: normalizeText(textParts.join(' ')),
            record: value,
            url: firstObjectValue(value, ['link', 'url', 'guid', 'slug']),
        }].filter((record) => record.text);
    }
    return Object.values(value).flatMap((child) => jsonRecords(child));
}

function getRecords(response, format, selector, useRequestedUrlForRecords = false, jsonContentSelector = '', jsonContentDateSelector = '', jsonContentTimeSelector = '') {
    const actualFormat = format === 'auto'
        ? (/json/i.test(response.snapshot?.contentType ?? '') ? 'json'
            : /xml|rss/i.test(response.snapshot?.contentType ?? '') ? 'rss' : 'html')
        : format;
    if (actualFormat === 'json') {
        try {
            const records = jsonRecords(response.json());
            if (!jsonContentSelector) return records;
            return records.flatMap((record) => {
                const rendered = record.record?.content?.rendered;
                if (typeof rendered !== 'string') return [record];
                const document = new JSDOM(rendered).window.document;
                const elements = [...document.querySelectorAll(jsonContentSelector)];
                if (!elements.length) return [record];
                return elements.map((element) => {
                    const text = normalizeText(element.textContent);
                    let structuredInterval = null;
                    if (jsonContentDateSelector && jsonContentTimeSelector) {
                        const dateText = normalizeText(element.querySelector(jsonContentDateSelector)?.textContent);
                        const timeText = normalizeText(element.querySelector(jsonContentTimeSelector)?.textContent);
                        const firstDate = dateText.match(new RegExp(DATE, 'iu'))?.[0];
                        const times = timeText.match(new RegExp(TIME, 'giu')) ?? [];
                        if (firstDate && times.length >= 2) {
                            structuredInterval = {
                                startDate: `${firstDate} ${times[0]}`,
                                endDate: `${firstDate} ${times.at(-1)}`,
                            };
                        }
                    }
                    return {
                        ...record,
                        text,
                        record: structuredInterval,
                    };
                }).filter((item) => item.text);
            });
        } catch { return []; }
    }
    if (actualFormat === 'rss' || actualFormat === 'xml') return rssRecords(response.text);
    return htmlRecords(response.text, selector, useRequestedUrlForRecords ? response.snapshot?.requestedUrl ?? '' : '');
}

function hasEmptyOutageTable(html) {
    try {
        const document = new JSDOM(html).window.document;
        return [...document.querySelectorAll('table')].some((table) => {
            const rows = [...table.querySelectorAll('tr')];
            if (!rows.length || rows.some((row) => row.querySelector('td'))) return false;
            const headings = normalizeText(table.textContent);
            return /(?:data|termin|adres|ulic|incydent|awari|przerw|wyłączen)/iu.test(headings)
                && /(?:adres|ulic|incydent)/iu.test(headings);
        });
    } catch {
        return false;
    }
}

export async function fetchWaterSource(context, source, config) {
    let response;
    try {
        response = await context.fetchSource(source.url, source.init);
    } catch (error) {
        if (!config.renderFallback || typeof context.renderPage !== 'function') throw error;
    }
    if (response?.ok || !config.renderFallback || typeof context.renderPage !== 'function') return response;

    const rendered = await context.renderPage(source.url, config.renderOptions ?? {});
    const text = rendered.html ?? rendered.text ?? '';
    const status = rendered.status ?? rendered.snapshot?.httpStatus ?? null;
    return {
        ...rendered,
        snapshot: rendered.snapshot,
        ok: rendered.ok ?? (status == null || (status >= 200 && status < 400)),
        text,
        json() {
            return JSON.parse(text);
        },
    };
}

function cleanStructuredStreet(value) {
    let street = normalizeText(value);
    street = street.replace(/[.!?]\s*(?:informujemy|zapewniamy|przepraszamy|za\s+utrudn\w*|przewidywan\w*|w\s+związku\b)[\s\S]*$/iu, '');
    street = street.replace(/\s+(?:informujemy|zapewniamy|przepraszamy|za\s+utrudn\w*|przewidywan\w*)\b[\s\S]*$/iu, '');
    street = street.split(/\s+(?:i|oraz)\s+/iu)[0];
    street = street.replace(new RegExp(`^${STREET_MARKER_PREFIX}\\s*`, 'iu'), '');
    return street.replace(/[.,;\s]+$/u, '').trim();
}

export function extractStreet(record, text, knownLocality = '') {
    const structured = firstObjectValue(record, ['street', 'streetName', 'street_name', 'ulica', 'ul']);
    if (structured) return cleanStructuredStreet(structured);
    const streetPattern = new RegExp(`(?:^|[^\\p{L}])${STREET_MARKER_PREFIX}\\s*([\\p{L}\\d][\\p{L}\\d .’'/-]*?)(?=\\s*(?:\\(\\s*)?(?:od|do|dnia|w\\s+dniu|pomiędzy|miedzy|na odcinku|w godz\\.?|godz\\.?|nr\\.?|numer|informujemy|zapewniamy|przepraszamy|typ\\s+incydentu|sprawdź)\\b|\\s+\\d{1,4}[a-z]?\\b|[,;]|[.!?](?=\\s+(?:za|informujemy|zapewniamy|przepraszamy|w\\s+związku|w\\s+dniu|czas|kontakt)\\b|$)|$)`, 'iu');
    const match = normalizeText(text).match(streetPattern);
    if (match) return cleanStructuredStreet(match[1]);

    if (knownLocality) {
        const sourceText = normalizeText(text);
        const localityIndex = sourceText.toLocaleLowerCase('pl-PL').indexOf(knownLocality.toLocaleLowerCase('pl-PL'));
        if (localityIndex >= 0) {
            const afterLocality = sourceText.slice(localityIndex + knownLocality.length);
            const cityAddress = afterLocality.match(/^\s*[,–—-]\s*([\p{L}][\p{L} .’'/-]*?)\s+\d{1,4}[a-z]?\b/iu);
            if (cityAddress) return cleanStructuredStreet(cityAddress[1]);
        }
    }
    return '';
}

function getLocality(record, text, fallback, providerScopedFallback = false) {
    const structured = firstObjectValue(record, ['locality', 'city', 'cityName', 'city_name', 'town', 'municipality', 'gmina']);
    const normalizeName = (value) => normalizeText(value).toLocaleLowerCase('pl-PL').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (structured) {
        const locality = normalizeText(structured);
        return {
            locality,
            providerScoped: Boolean(fallback && normalizeName(locality) === normalizeName(fallback)),
        };
    }
    if (fallback && providerScopedFallback) {
        return { locality: normalizeText(fallback), providerScoped: true };
    }
    const match = normalizeText(text).match(/(?:\bw miejscowości\s+|\bmiasto\s*[:\-]?\s*|\bgmina\s*[:\-]?\s*|\b)([A-ZĄĆĘŁŃÓŚŹŻ][\p{L}-]+(?:\s+[A-ZĄĆĘŁŃÓŚŹŻ][\p{L}-]+)?)\s*,?\s*(?:ulica|ulicy|ul\.?)/u);
    if (match) {
        const locality = normalizeText(match[1]);
        return {
            locality,
            providerScoped: Boolean(fallback && normalizeName(locality) === normalizeName(fallback)),
        };
    }
    if (fallback) {
        if (normalizeName(text).includes(normalizeName(fallback))) {
            return { locality: normalizeText(fallback), providerScoped: true };
        }
    }
    return { locality: '', providerScoped: false };
}

function toSample(context, config, record, sourceUrl, snapshot) {
    const text = normalizeText(record.text);
    const interval = extractStructuredInterval(record.record) || extractIntervalFromText(text);
    if (!interval) return { kind: 'missing-interval' };
    const street = extractStreet(record.record, text, config.locality);
    if (!street) return { kind: 'missing-street' };
    const localityResult = getLocality(record.record, text, config.locality, config.localityIsProviderScoped);
    if (!localityResult.locality) return { kind: 'missing-locality' };

    let start;
    let end;
    const normalize = (raw) => normalizeDateTime(raw.replace(/\bgodz\.?\s*/giu, '').replace(/\s*r\.?$/iu, ''), {
        timeZone: context.definition.timeZone || 'Europe/Warsaw',
    });
    try {
        start = normalize(interval.startRaw);
        end = normalize(interval.endRaw);
    } catch {
        return { kind: 'invalid-interval' };
    }
    if (end.epochMs < Date.now()) return { kind: 'expired' };

    let officialUrl = sourceUrl;
    if (record.url) {
        try {
            const candidateUrl = new URL(record.url, sourceUrl);
            if (candidateUrl.origin === new URL(sourceUrl).origin) officialUrl = candidateUrl.toString();
        } catch { /* keep the configured official source URL */ }
    }
    const identity = record.record
        ? firstObjectValue(record.record, ['id', 'guid', 'slug', 'link'])
        : '';
    return {
        kind: 'sample',
        sample: {
            noticeKey: createHash('sha256').update(`${context.definition.providerId}\n${identity || officialUrl}\n${text}`).digest('hex'),
            locality: localityResult.locality,
            localityIsProviderScoped: localityResult.providerScoped,
            street,
            sourceMessage: text,
            sourceStartRaw: interval.startRaw,
            sourceEndRaw: interval.endRaw,
            sourceStart: start.instant,
            sourceEnd: end.instant,
            sourceEvidence: {
                url: officialUrl,
                ...(snapshot?.savedPath
                    ? { snapshotPath: snapshot.savedPath }
                    : { missingCopyReason: snapshot?.captureError || 'Source body copy was unavailable or disabled.' }),
            },
        },
    };
}

function hasUnparsedExplicitInterval(text) {
    const normalized = normalizeText(text);
    const dates = [...normalized.matchAll(new RegExp(DATE, 'giu'))];
    if (dates.length === 0) return false;

    const rangePatterns = [
        new RegExp(String.raw`${TIME}\s*[-–—]\s*${TIME}`, 'giu'),
        new RegExp(String.raw`\b(?:od|from)\b[\s\S]{0,30}${TIME}[\s\S]{0,80}\b(?:do|to)\b[\s\S]{0,30}${TIME}`, 'giu'),
        new RegExp(String.raw`\bw\s+przedziale\b[\s\S]{0,100}${TIME}[\s\S]{0,60}${TIME}`, 'giu'),
    ];

    return rangePatterns.some((pattern) => [...normalized.matchAll(pattern)].some((range) => {
        const date = dates.findLast((candidate) => candidate.index < range.index);
        return date != null && range.index - (date.index + date[0].length) <= 240;
    }));
}

export async function readWaterSample(context, config) {
    if (context.definition.providerId !== config.providerId) {
        return { kind: 'unreadable', reason: `Reader ID mismatch: expected ${config.providerId}` };
    }

    const sources = [
        { url: context.definition.sourceUrl, format: config.format ?? 'auto', init: config.requestInit ?? {} },
        ...(config.additionalSources ?? []).map((source) => typeof source === 'string'
            ? { url: source, format: config.format ?? 'auto', init: {} }
            : { url: source.url, format: source.format ?? config.format ?? 'auto', init: source.init ?? {} }),
    ].filter((source) => source.url);
    const failed = [];
    let sawReachableSource = false;
    let sawOutageText = false;
    let sawExplicitEmpty = false;
    let sawInvalidFormat = false;
    const missing = { interval: 0, street: 0, locality: 0, expired: 0 };

    for (const source of sources) {
        let response;
        try {
            response = await fetchWaterSource(context, source, config);
        } catch (error) {
            failed.push(error.message);
            continue;
        }
        if (!response.ok) {
            failed.push(`HTTP ${response.snapshot?.httpStatus ?? 'error'}`);
            continue;
        }
        sawReachableSource = true;
        const records = getRecords(
            response,
            source.format,
            config.recordSelector,
            config.useRequestedUrlForRecords,
            config.jsonContentSelector,
            config.jsonContentDateSelector,
            config.jsonContentTimeSelector,
        );
        const body = normalizeText(response.text);
        const isStructuredFeed = source.format === 'rss' || source.format === 'xml'
            || (source.format === 'auto' && /xml|rss/i.test(response.snapshot?.contentType ?? ''));
        if (EMPTY_WORDS.test(body) || (!records.length && isStructuredFeed)
            || ((source.format === 'html' || (source.format === 'auto' && /html/i.test(response.snapshot?.contentType ?? '')))
                && hasEmptyOutageTable(response.text))) {
            sawExplicitEmpty = true;
        }
        for (const record of records) {
            // Some public feeds publish an explicit "Brak awarii" item instead
            // of an empty feed. Its category may still contain "Awarie", so
            // classify the status before the broad outage-keyword check below.
            if (EMPTY_WORDS.test(record.text)) {
                sawExplicitEmpty = true;
                continue;
            }
            if (!OUTAGE_WORDS.test(record.text)) continue;
            sawOutageText = true;
            const result = toSample(context, config, record, source.url, response.snapshot);
            if (result.kind === 'sample') return result;
            if (result.kind === 'invalid-interval') sawInvalidFormat = true;
            else if (result.kind === 'missing-interval' && hasUnparsedExplicitInterval(record.text)) sawInvalidFormat = true;
            else if (result.kind.startsWith('missing-')) missing[result.kind.slice('missing-'.length)] += 1;
            else if (result.kind === 'expired') missing.expired += 1;
        }

        if (config.followLinks) {
            const seen = new Set();
            const origin = new URL(source.url).origin;
            let fetched = 0;
            for (const record of records) {
                if (EMPTY_WORDS.test(record.text)) continue;
                if (!record.url) continue;
                let detailUrl;
                try { detailUrl = new URL(record.url, source.url); } catch { continue; }
                const pathTail = detailUrl.pathname.split('/').filter(Boolean).at(-1) ?? '';
                const linkText = `${pathTail} ${record.text}`;
                if (NON_NOTICE_LINK_WORDS.test(linkText)) continue;
                const noticePath = /awari|przerw|wyłączen|komunikat|notice|article|artykul|idn|planned|failure/i.test(linkText);
                if (!OUTAGE_WORDS.test(record.text) && !noticePath) continue;
                if (detailUrl.origin !== origin || detailUrl.toString() === source.url || seen.has(detailUrl.toString())) continue;
                seen.add(detailUrl.toString());
                if (++fetched > (config.maxDetailPages ?? 4)) break;
                let detail;
                try { detail = await fetchWaterSource(context, { url: detailUrl.toString(), init: config.detailRequestInit ?? {} }, config); }
                catch (error) { failed.push(error.message); continue; }
                if (!detail.ok) continue;
                for (const detailRecord of getRecords(
                    detail,
                    config.detailFormat ?? source.format,
                    config.detailRecordSelector,
                    config.detailUseRequestedUrlForRecords ?? config.useRequestedUrlForRecords,
                    config.detailJsonContentSelector ?? config.jsonContentSelector,
                    config.detailJsonContentDateSelector ?? config.jsonContentDateSelector,
                    config.detailJsonContentTimeSelector ?? config.jsonContentTimeSelector,
                )) {
                    if (!OUTAGE_WORDS.test(detailRecord.text)) continue;
                    sawOutageText = true;
                    const result = toSample(context, config, detailRecord, detailUrl.toString(), detail.snapshot);
                    if (result.kind === 'sample') return result;
                    if (result.kind === 'invalid-interval') sawInvalidFormat = true;
                    else if (result.kind === 'missing-interval' && hasUnparsedExplicitInterval(detailRecord.text)) sawInvalidFormat = true;
                    else if (result.kind.startsWith('missing-')) missing[result.kind.slice('missing-'.length)] += 1;
                    else if (result.kind === 'expired') missing.expired += 1;
                }
            }
        }

        if (!records.length && !isStructuredFeed && OUTAGE_WORDS.test(body) && !EMPTY_WORDS.test(body)) {
            sawOutageText = true;
            sawInvalidFormat = true;
        }
    }

    if (!sawReachableSource) {
        return { kind: 'unreadable', reason: `Official source unavailable${failed.length ? `: ${failed.join('; ')}` : ''}` };
    }
    if (failed.length) {
        return { kind: 'unreadable', reason: `One or more official outage sources were unavailable: ${failed.join('; ')}` };
    }
    if (sawInvalidFormat) {
        return { kind: 'unreadable', reason: 'Non-empty official outage content had a date/time format this reader could not normalize.' };
    }
    if (sawOutageText) {
        const details = [];
        if (missing.interval) details.push(`${missing.interval} notice(s) did not provide an explicit start/end interval`);
        if (missing.street) details.push(`${missing.street} notice(s) did not identify an affected street`);
        if (missing.locality) details.push(`${missing.locality} notice(s) did not identify a resolvable locality`);
        if (missing.expired) details.push(`${missing.expired} notice(s) had an interval that had already ended`);
        return {
            kind: 'no-sample',
            reason: details.length
                ? `No qualifying current notice was found: ${details.join('; ')}.`
                : 'No qualifying current notice was found.',
        };
    }
    if (sawExplicitEmpty) return { kind: 'no-sample', reason: 'Official list currently reports no outages' };
    return {
        kind: 'unreadable',
        reason: 'Official source did not confirm an empty outage list and no notice could be identified.',
    };
}
