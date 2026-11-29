import { createHash } from 'node:crypto';
import { JSDOM } from 'jsdom';
import { normalizeDateTime } from '../lib/time.mjs';

const DATE = String.raw`(?:\d{4}-\d{2}-\d{2}|\d{1,2}[./-]\d{1,2}[./-]\d{4}|\d{1,2}\s+[\p{L}]+\s+\d{4})`;
const TIME = String.raw`\d{1,2}[:.]\d{2}(?::\d{2})?`;
const TIME_LABEL = String.raw`(?:godz(?:ina|iny)?\.?\s*)?`;
const FULL_RANGE = new RegExp(
    `(${DATE})\\s*(?:r\\.?\\s*)?${TIME_LABEL}(${TIME})[\\s\\S]{0,130}?(?:do|[–—-])\\s*(?:(${DATE})\\s*(?:r\\.?\\s*)?${TIME_LABEL})?(${TIME})`,
    'iu',
);
const SINGLE_DATE_RANGE = new RegExp(
    `(?:w\\s+dniu|dnia|od\\s+dnia|na\\s+dzień)?\\s*(${DATE})\\s*(?:r\\.?\\s*)?[^;\\n]{0,100}?od\\s*${TIME_LABEL}(${TIME})[^;\\n]{0,100}?(?:do|[–—-])\\s*${TIME_LABEL}(${TIME})`,
    'iu',
);
const OUTAGE_WORDS = /\b(?:awari|przerwa|wyłącze|wstrzym|brak przerw|brak awarii|remont|zakłóce)\w*/iu;
const EXPLICIT_EMPTY_PAGE = /(?:nie prowadzi obecnie żadnych prac(?: związanych z zatrzymaniem dostawy ciepła)?|brak (?:aktualnych )?(?:awarii|przerw|zakłóceń))/iu;
const VAGUE_END_WORDS = /(?:\bdo\s+(?:późnych\s+)?(?:godzin?\s+)?(?:popołudniow\w*|wieczorn\w*|porann\w*|odwołania|końca\s+dnia)|\b(?:godziny|godzinach)\s+(?:popołudniow\w*|wieczorn\w*))/iu;
const LINK_WORDS = /(?:awari|przerw|wyłączen|komunikat|remont|harmonogram|\.pdf)/iu;
const NON_NOTICE_LINK_WORDS = /(?:zgłoś|zglos|formularz|kontakt|taryf|cennik|konkurs|regulamin)/iu;
const STREET_MARKER = /\b(?:ul(?:ica)?\.?|al(?:eja)?\.?|pl(?:ac)?\.?|os(?:iedle)?\.?)\s+([^;\n|]+)/giu;
const LOCALITY_MARKER = /(?:miejscowość|miasto|locality)\s*:\s*([^,;\n.]+)/iu;
const EXPLICIT_CITY_PHRASE = /(?:w\s+mieście|w\s+miejscowości|miasto\s+)([\p{L}][\p{L}\s-]{1,40})/iu;

export function plainText(value) {
    const document = new JSDOM(String(value ?? '')).window.document;
    document.querySelectorAll('script, style, noscript').forEach((node) => node.remove());
    document.querySelectorAll('br, p, li, tr').forEach((node) => {
        node.before(document.createTextNode(' '));
        node.after(document.createTextNode(' '));
    });
    for (const sup of document.querySelectorAll('sup')) {
        const precedingText = sup.previousSibling?.textContent ?? '';
        if (/\d\s*$/u.test(precedingText) && /^\s*\d{2}\s*$/u.test(sup.textContent ?? '')) {
            sup.before(document.createTextNode(':'));
        }
    }
    return document.body.textContent
        .replace(/[\u00a0\u202f]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function localDayStart(timeZone, now = new Date()) {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).formatToParts(now).map((part) => [part.type, part.value]));
    return normalizeDateTime(`${parts.year}-${parts.month}-${parts.day} 00:00`, { timeZone }).epochMs;
}

function containsOnlyPastDates(text, timeZone) {
    const dates = [...String(text ?? '').matchAll(new RegExp(DATE, 'giu'))].map((match) => match[0]);
    if (!dates.length) return false;
    const todayStart = localDayStart(timeZone);
    const epochs = dates.map((date) => {
        try {
            return normalizeDateTime(`${date.replace(/\s*r\.?$/iu, '')} 00:00`, { timeZone }).epochMs;
        } catch {
            return null;
        }
    });
    return epochs.every((epoch) => epoch != null && epoch < todayStart);
}

function firstStreet(text) {
    const affectedSection = String(text ?? '').match(/\b(?:pozbawieni\s+zostaną\s+odbiorcy|odbiorcy|do\s+niżej\s+wymienionych\s+budynków|budynki|adresy)\s*:\s*/iu);
    const searchText = affectedSection ? text.slice(affectedSection.index + affectedSection[0].length) : text;
    STREET_MARKER.lastIndex = 0;
    const match = STREET_MARKER.exec(searchText);
    if (!match) return null;

    let street = match[1]
        .split(/\s+(?:od|do|w dniu|dnia|godz(?:ina|iny)?\.?)(?:\s|$)/iu)[0]
        .split(/\s+(?=(?:ul(?:ica)?\.?|al(?:eja)?\.?|pl(?:ac)?\.?|os(?:iedle)?\.?)\s)/iu)[0]
        .split(/[;,\n]/u)[0]
        .trim();
    street = street.replace(/[.:,;]+$/u, '').trim();
    street = street.replace(/\s+(?:nr\.?\s*)?\d+[a-z]?(?:\s*[-/]\s*\d+[a-z]?)?(?:\s*,\s*\d+[a-z]?(?:\s*[-/]\s*\d+[a-z]?)?)*\s*$/iu, '').trim();
    street = street.replace(/[.:,;\s]+$/u, '').trim();
    return street.length >= 3 ? street : null;
}

function titleCityCandidate(title) {
    const cleaned = plainText(title).split('(')[0].trim();
    const suffix = cleaned.split(/\s[-–—:]\s/u).at(-1)?.trim();
    if (!suffix || suffix === cleaned || suffix.split(/\s+/u).length > 4) return null;
    if (OUTAGE_WORDS.test(suffix) || hasScheduleLikeText(suffix)) return null;
    return suffix;
}

function foldLocation(value) {
    return String(value ?? '')
        .toLocaleLowerCase('pl-PL')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
}

function resolveKnownLocality(text, knownLocalities = []) {
    const tokens = foldLocation(text).match(/[a-z0-9]+/g) ?? [];
    for (const city of knownLocalities) {
        const cityTokens = foldLocation(city).match(/[a-z0-9]+/g) ?? [];
        const stems = cityTokens.map((token) => token.length > 1 ? token.slice(0, -1) : token);
        if (stems.some((stem) => tokens.some((token) => token.startsWith(stem)))) return city;
    }
    return null;
}

function localityFromText(text, configuredLocality, knownLocalities = [], title = '') {
    const marked = text.match(LOCALITY_MARKER)?.[1]?.trim();
    if (marked) {
        const known = resolveKnownLocality(marked, knownLocalities);
        const locality = known ?? marked;
        return {
            locality,
            providerScoped: Boolean(known)
                || Boolean(configuredLocality && foldLocation(locality) === foldLocation(configuredLocality)),
        };
    }
    const explicit = text.match(EXPLICIT_CITY_PHRASE)?.[1]?.trim();
    if (explicit) {
        const city = explicit.split(/\s+(?:dnia|w dniu|ul\.?|alei|przy\s+ul\.?)/iu)[0].trim();
        const known = resolveKnownLocality(city, knownLocalities);
        const locality = known ?? city;
        return {
            locality,
            providerScoped: Boolean(known)
                || Boolean(configuredLocality && foldLocation(locality) === foldLocation(configuredLocality)),
        };
    }
    const mentioned = resolveKnownLocality(text, knownLocalities);
    if (mentioned) return { locality: mentioned, providerScoped: true };
    if (configuredLocality) return { locality: configuredLocality, providerScoped: true };
    return { locality: titleCityCandidate(title), providerScoped: false };
}

function rawStamp(date, time) {
    return `${date.replace(/\s*r\.?$/iu, '').trim()} ${time.trim()}`;
}

function parseInterval(text) {
    let match = text.match(FULL_RANGE);
    if (match) {
        return {
            sourceStartRaw: rawStamp(match[1], match[2]),
            sourceEndRaw: rawStamp(match[3] ?? match[1], match[4]),
        };
    }
    match = text.match(SINGLE_DATE_RANGE);
    if (match) {
        return {
            sourceStartRaw: rawStamp(match[1], match[2]),
            sourceEndRaw: rawStamp(match[1], match[3]),
        };
    }
    return null;
}

function hasScheduleLikeText(text) {
    const dateLike = /\d{1,2}[./-]\d{1,2}[./-]\d{4}|\d{4}-\d{2}-\d{2}|\d{1,2}\s+[\p{L}]+\s+\d{4}/iu.test(text);
    return dateLike && /\d{1,2}[:.]\d{2}/u.test(text);
}

function sampleFromNotice({ text, title = '', noticeUrl, snapshot, context, defaultLocality, knownLocalities }) {
    const { providerId, timeZone } = context.definition;
    const interval = parseInterval(text);
    if (interval && containsOnlyPastDates(text, timeZone)) {
        return { kind: 'no-sample', reason: 'notice dates are all before today' };
    }
    if (!interval) {
        if (VAGUE_END_WORDS.test(text)) {
            return { kind: 'no-sample', reason: 'notice does not provide an explicit end time' };
        }
        if (containsOnlyPastDates(text, timeZone)) {
            return { kind: 'no-sample', reason: 'notice dates are all before today' };
        }
        return hasScheduleLikeText(text)
            ? { kind: 'unreadable', reason: `${providerId}: notice has schedule-like text in an unsupported format` }
            : { kind: 'no-sample', reason: 'notice does not provide explicit start and end times' };
    }

    const street = firstStreet(text);
    if (!street) return { kind: 'no-sample', reason: 'notice has no identifiable affected street' };

    const localityResult = localityFromText(text, defaultLocality, knownLocalities, title);
    if (!localityResult.locality) return { kind: 'no-sample', reason: 'notice locality is not explicit or configured for this source' };

    let sourceStart;
    let sourceEnd;
    try {
        sourceStart = normalizeDateTime(interval.sourceStartRaw, { timeZone });
        sourceEnd = normalizeDateTime(interval.sourceEndRaw, { timeZone });
    } catch (error) {
        return { kind: 'unreadable', reason: `${providerId}: notice time could not be normalized: ${error.message}` };
    }
    if (sourceEnd.epochMs < Date.now()) {
        return { kind: 'no-sample', reason: 'notice outage interval has already ended' };
    }

    const sourceMessage = text.trim();
    const noticeKey = noticeUrl || `${providerId}:${createHash('sha256').update(sourceMessage).digest('hex').slice(0, 16)}`;
    return {
        kind: 'sample',
        sample: {
            noticeKey,
            locality: localityResult.locality,
            localityIsProviderScoped: localityResult.providerScoped,
            street,
            sourceMessage,
            sourceStartRaw: interval.sourceStartRaw,
            sourceEndRaw: interval.sourceEndRaw,
            sourceStart: sourceStart.instant,
            sourceEnd: sourceEnd.instant,
            sourceEvidence: {
                url: noticeUrl ?? snapshot.requestedUrl,
                retrievedAt: snapshot.retrievedAt,
                sha256: snapshot.sha256,
                ...(snapshot.savedPath
                    ? { snapshotPath: snapshot.savedPath }
                    : { missingCopyReason: snapshot.captureError ?? 'source copy was not available to the reader' }),
            },
        },
    };
}

function htmlCandidates(html, pageUrl, snapshot, extraCandidateSelectors = []) {
    const dom = new JSDOM(html, { url: pageUrl });
    const document = dom.window.document;
    const selector = [
        'article, .item-page, .item, .post, .news-item, .blog-item, .komunikat, .notice, li, tr, p',
        ...extraCandidateSelectors,
    ].join(', ');
    const seen = new Set();
    const candidates = [];

    for (const element of document.querySelectorAll(selector)) {
        const text = plainText(element.innerHTML);
        if (text.length < 30 || text.length > 8_000 || seen.has(text)) continue;
        seen.add(text);
        const link = element.querySelector('a[href]');
        candidates.push({
            title: plainText(element.querySelector('h1,h2,h3,h4,.title')?.textContent ?? ''),
            text,
            link: link ? new URL(link.getAttribute('href'), pageUrl).href : pageUrl,
            snapshot,
        });
    }

    const bodyText = plainText(document.body?.innerHTML ?? '');
    if (candidates.length === 0 && bodyText.length <= 8_000 && bodyText && !seen.has(bodyText)) {
        candidates.push({ title: '', text: bodyText, link: pageUrl, snapshot });
    }
    return { candidates, document };
}

function findSample(candidates, options) {
    let sawUnreadable = false;
    for (const candidate of candidates) {
        if (!OUTAGE_WORDS.test(candidate.text) && !hasScheduleLikeText(candidate.text)) continue;
        const result = sampleFromNotice({
            text: candidate.text,
            title: candidate.title,
            noticeUrl: candidate.link,
            snapshot: candidate.snapshot,
            context: options.context,
            defaultLocality: options.defaultLocality,
            knownLocalities: options.knownLocalities,
        });
        if (result.kind === 'sample') return result;
        if (result.kind === 'unreadable') sawUnreadable = true;
    }
    return {
        kind: sawUnreadable ? 'unreadable' : 'no-sample',
        reason: sawUnreadable
            ? `${options.context.definition.providerId}: list contains schedule-like text but no notice could be parsed`
            : 'no current notice with an explicit street and start/end values',
    };
}

export function readHtmlContentSample(html, snapshot, context, {
    defaultLocality,
    knownLocalities = [],
    extraCandidateSelectors = [],
} = {}) {
    const parsed = htmlCandidates(html, snapshot.requestedUrl, snapshot, extraCandidateSelectors);
    return findSample(parsed.candidates, { context, defaultLocality, knownLocalities });
}

async function linkedNoticePages(context, document, baseUrl, { maxArticlePages, saveCapture }) {
    const urls = [];
    const seen = new Set([baseUrl]);
    for (const anchor of document.querySelectorAll('a[href]')) {
        const href = anchor.getAttribute('href');
        const linkText = `${anchor.textContent} ${href ?? ''}`;
        if (!href || !LINK_WORDS.test(linkText) || NON_NOTICE_LINK_WORDS.test(linkText)) continue;
        let url;
        try {
            url = new URL(href, baseUrl);
        } catch {
            continue;
        }
        if (/\/(?:page|strona)\/\d+\/?$/iu.test(url.pathname) || /[?&](?:paged|page)=\d+(?:&|$)/iu.test(url.search)) continue;
        if (url.origin !== new URL(baseUrl).origin || seen.has(url.href)) continue;
        seen.add(url.href);
        urls.push(url.href);
        if (urls.length >= maxArticlePages) break;
    }

    const pages = [];
    for (const url of urls) {
        try {
            const response = await context.fetchSource(url, { saveCapture });
            if (!response.ok) continue;
            pages.push(htmlCandidates(response.text, response.snapshot.requestedUrl, response.snapshot));
        } catch {
            // Keep going; other official notice pages may still provide a qualifying sample.
        }
    }
    return pages;
}

export async function readHtmlList(context, {
    defaultLocality,
    knownLocalities = [],
    maxArticlePages = 8,
    useBrowser = false,
    saveCapture = true,
    unreadablePagePatterns = [],
    extraCandidateSelectors = [],
} = {}) {
    const { providerId, sourceUrl } = context.definition;
    let response;
    try {
        response = useBrowser
            ? await context.renderPage(sourceUrl, { saveCapture })
            : await context.fetchSource(sourceUrl, { saveCapture });
    } catch (error) {
        return { kind: 'unreadable', reason: `${providerId}: ${error.message}` };
    }
    const snapshot = response.snapshot ?? {
        providerId,
        requestedUrl: response.url ?? sourceUrl,
        retrievedAt: response.retrievedAt ?? new Date().toISOString(),
        httpStatus: response.status ?? null,
        contentType: response.contentType ?? 'text/html; charset=utf-8',
        savedPath: null,
        sha256: null,
        captureError: 'rendered page metadata was not supplied',
    };
    const ok = response.ok ?? (response.status == null || (response.status >= 200 && response.status < 300));
    if (!ok) return { kind: 'unreadable', reason: `${providerId}: source HTTP ${snapshot.httpStatus}`, snapshot };
    const html = useBrowser ? response.html : response.text;
    if (!html?.trim()) return { kind: 'unreadable', reason: `${providerId}: source returned an empty body`, snapshot };
    const visiblePage = plainText(html);
    const blockedPattern = unreadablePagePatterns.find((pattern) => pattern.test(visiblePage));
    if (blockedPattern) return { kind: 'unreadable', reason: `${providerId}: official source returned a browser or access challenge`, snapshot };

    const listing = htmlCandidates(html, snapshot.requestedUrl, snapshot, extraCandidateSelectors);
    const options = { context, defaultLocality, knownLocalities };
    const direct = findSample(listing.candidates, options);
    if (direct.kind === 'sample') return direct;
    if (EXPLICIT_EMPTY_PAGE.test(visiblePage)) {
        return { kind: 'no-sample', reason: 'official list currently reports no outages' };
    }
    if (direct.kind === 'unreadable') return direct;

    const linkedPages = await linkedNoticePages(context, listing.document, response.snapshot.requestedUrl, { maxArticlePages, saveCapture });
    const linked = findSample(linkedPages.flatMap((page) => page.candidates), options);
    if (linked.kind === 'sample' || linked.kind === 'unreadable') return linked;

    const visible = listing.candidates.map((candidate) => candidate.text).join(' ');
    if (/brak\s+(?:planowanych\s+)?(?:przerw|awarii|wyłączeń)|nie\s+prowadzi\s+obecnie\s+żadnych\s+prac/iu.test(visible)) {
        return { kind: 'no-sample', reason: 'official list currently reports no outages' };
    }
    return linked;
}

function splitContentBlocks(value) {
    if (!/<(?:p|li|tr|article|section)(?:\s|>)/iu.test(value)) return [plainText(value)];
    const document = new JSDOM(String(value ?? '')).window.document;
    const blocks = [...document.querySelectorAll('p, li, tr, article, section')]
        .filter((block) => !block.querySelector('p, li, tr, article, section'))
        .map((block) => plainText(block.innerHTML))
        .filter(Boolean);
    return blocks.length > 1 ? [...new Set(blocks)] : [plainText(value)];
}

export async function readRssList(context, {
    defaultLocality,
    knownLocalities = [],
    saveCapture = true,
    splitContentBlocks: splitContentBlocksEnabled = false,
} = {}) {
    const { providerId, sourceUrl } = context.definition;
    let response;
    try {
        response = await context.fetchSource(sourceUrl, { saveCapture, headers: { accept: 'application/rss+xml, application/xml, text/xml' } });
    } catch (error) {
        return { kind: 'unreadable', reason: `${providerId}: ${error.message}` };
    }
    if (!response.ok) return { kind: 'unreadable', reason: `${providerId}: source HTTP ${response.snapshot.httpStatus}`, snapshot: response.snapshot };

    let document;
    try {
        document = new JSDOM(response.text, { contentType: 'text/xml' }).window.document;
    } catch (error) {
        return { kind: 'unreadable', reason: `${providerId}: invalid XML feed: ${error.message}` };
    }
    const items = [...document.getElementsByTagName('item')];
    const entries = items.flatMap((item) => {
        const title = item.getElementsByTagName('title')[0]?.textContent ?? '';
        const description = item.getElementsByTagName('description')[0]?.textContent ?? '';
        const link = item.getElementsByTagName('link')[0]?.textContent ?? response.snapshot.requestedUrl;
        const encoded = item.getElementsByTagName('content:encoded')[0]?.textContent ?? '';
        const titleText = plainText(title);
        const content = [description, encoded].filter(Boolean);
        const contentBlocks = splitContentBlocksEnabled
            ? [...new Set(content.flatMap(splitContentBlocks))]
            : [plainText(content.join(' '))];
        return contentBlocks.map((block) => ({
            title: titleText,
            text: plainText(`${titleText} ${block}`),
            link,
            snapshot: response.snapshot,
        }));
    });
    if (!items.length && !document.querySelector('rss, feed, channel')) {
        return { kind: 'unreadable', reason: `${providerId}: non-empty response is not an RSS/Atom feed`, snapshot: response.snapshot };
    }
    return findSample(entries, { context, defaultLocality, knownLocalities });
}

export async function readWordPressList(context, { defaultLocality, knownLocalities = [], saveCapture = true } = {}) {
    const { providerId, sourceUrl } = context.definition;
    let response;
    try {
        response = await context.fetchSource(sourceUrl, { saveCapture, headers: { accept: 'application/json' } });
    } catch (error) {
        return { kind: 'unreadable', reason: `${providerId}: ${error.message}` };
    }
    if (!response.ok) return { kind: 'unreadable', reason: `${providerId}: source HTTP ${response.snapshot.httpStatus}`, snapshot: response.snapshot };

    let posts;
    try {
        posts = response.json();
    } catch (error) {
        return { kind: 'unreadable', reason: `${providerId}: invalid JSON list: ${error.message}`, snapshot: response.snapshot };
    }
    if (!Array.isArray(posts)) return { kind: 'unreadable', reason: `${providerId}: JSON response is not a list`, snapshot: response.snapshot };
    const entries = posts.map((post) => ({
        title: plainText(post?.title?.rendered ?? post?.title ?? ''),
        text: plainText(`${post?.title?.rendered ?? post?.title ?? ''} ${post?.content?.rendered ?? post?.content ?? post?.excerpt?.rendered ?? ''}`),
        link: post?.link ?? response.snapshot.requestedUrl,
        snapshot: response.snapshot,
    }));
    return findSample(entries, { context, defaultLocality, knownLocalities });
}

export async function readFortumCityList(context) {
    const { providerId, sourceUrl, timeZone } = context.definition;
    const citiesUrl = 'https://formularz.fortum.pl/api/v1/teryt/cities';
    let cityResponse;
    try {
        cityResponse = await context.fetchSource(citiesUrl, { headers: { accept: 'application/json' } });
    } catch (error) {
        return { kind: 'unreadable', reason: `${providerId}: ${error.message}` };
    }
    if (!cityResponse.ok) return { kind: 'unreadable', reason: `${providerId}: city list HTTP ${cityResponse.snapshot.httpStatus}`, snapshot: cityResponse.snapshot };

    let cities;
    try {
        cities = cityResponse.json();
    } catch (error) {
        return { kind: 'unreadable', reason: `${providerId}: invalid city-list JSON: ${error.message}`, snapshot: cityResponse.snapshot };
    }
    if (!Array.isArray(cities)) return { kind: 'unreadable', reason: `${providerId}: city list is not a JSON array`, snapshot: cityResponse.snapshot };

    const maxCities = 50;
    const citiesToCheck = cities.slice(0, maxCities);
    for (const city of citiesToCheck) {
        if (!city?.cityGuid || !Number.isInteger(Number(city.regionId)) || !city.cityName) continue;
        for (const current of [true, false]) {
            const url = new URL(sourceUrl);
            url.searchParams.set('cityGuid', city.cityGuid);
            url.searchParams.set('regionId', String(city.regionId));
            url.searchParams.set('current', String(current));
            let response;
            try {
                response = await context.fetchSource(url.href, { headers: { accept: 'application/json' } });
            } catch {
                continue;
            }
            if (!response.ok) continue;
            let payload;
            try {
                payload = response.json();
            } catch {
                continue;
            }
            if (!Array.isArray(payload?.points)) continue;

            for (const point of payload.points) {
                const sourceStartRaw = point.startDate ?? point.start_date;
                const sourceEndRaw = point.endDate ?? point.end_date;
                const sourceMessage = plainText(point.message ?? '');
                if (!sourceStartRaw || !sourceEndRaw || !sourceMessage) continue;
                const street = firstStreet(sourceMessage);
                if (!street) continue;
                let sourceStart;
                let sourceEnd;
                try {
                    sourceStart = normalizeDateTime(String(sourceStartRaw), { timeZone });
                    sourceEnd = normalizeDateTime(String(sourceEndRaw), { timeZone });
                } catch {
                    continue;
                }
                if (sourceEnd.epochMs < Date.now()) continue;
                return {
                    kind: 'sample',
                    sample: {
                        noticeKey: String(point.switchOffId ?? point.switch_off_id ?? `${city.cityGuid}:${sourceStartRaw}`),
                        locality: city.cityName,
                        street,
                        sourceMessage,
                        sourceStartRaw: String(sourceStartRaw),
                        sourceEndRaw: String(sourceEndRaw),
                        sourceStart: sourceStart.instant,
                        sourceEnd: sourceEnd.instant,
                        sourceEvidence: {
                            url: response.snapshot.requestedUrl,
                            retrievedAt: response.snapshot.retrievedAt,
                            sha256: response.snapshot.sha256,
                            ...(response.snapshot.savedPath
                                ? { snapshotPath: response.snapshot.savedPath }
                                : { missingCopyReason: response.snapshot.captureError ?? 'source copy was not available to the reader' }),
                        },
                    },
                };
            }
        }
    }
    if (cities.length > maxCities) {
        return { kind: 'unreadable', reason: `${providerId}: city scan reached its ${maxCities}-city bound before determining whether later regions have a qualifying notice` };
    }
    return { kind: 'no-sample', reason: 'no current or planned Fortum city list contained a qualifying notice with explicit street and times' };
}

export function readRenderedHtmlList(context, options = {}) {
    return readHtmlList(context, { ...options, useBrowser: true });
}
