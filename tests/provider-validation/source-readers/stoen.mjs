import { normalizeDateTime } from '../lib/time.mjs';

function clean(value) {
    return typeof value === 'string' ? value.replace(/[\u00a0\u202f]/g, ' ').replace(/\s+/g, ' ').trim() : '';
}

function explicitLocality(outage, address) {
    const keys = ['locality', 'cityName', 'city', 'townName', 'town'];
    for (const object of [address, outage]) {
        for (const key of keys) {
            const value = clean(object?.[key]);
            if (value) return value;
        }
    }
    return '';
}

function explicitStreet(address) {
    return clean(address?.streetName ?? address?.street);
}

function makeEvidence(url, snapshot) {
    const actualUrl = snapshot?.requestedUrl ?? url;
    if (snapshot?.savedPath) return { url: actualUrl, snapshotPath: snapshot.savedPath };
    return {
        url: actualUrl,
        missingCopyReason: snapshot?.captureError ?? 'The response copy was not saved by the source reader.',
    };
}

export async function readCurrentSample(context) {
    const pageUrl = context.definition.sourceUrl;
    const apiUrl = new URL('/public/api/planned-outage/search/compressed-report', pageUrl).toString();
    let response;
    try {
        response = await context.fetchSource(apiUrl, {
            method: 'POST',
            headers: {
                accept: 'application/json',
                'content-type': 'application/json',
                origin: new URL(pageUrl).origin,
                referer: `${new URL('/public/planned?pagelimit=9999', pageUrl).toString()}`,
            },
            body: JSON.stringify({
                id: null,
                area: null,
                outageStart: null,
                outageEnd: null,
                page: { limit: 9999, offset: 0 },
            }),
        });
    } catch (error) {
        return { kind: 'unreadable', reason: `Stoen planned-outage list request failed: ${error.message}` };
    }
    if (!response.ok) {
        return { kind: 'unreadable', reason: `Stoen planned-outage list returned HTTP ${response.snapshot?.httpStatus ?? 'error'}.` };
    }

    let outages;
    try {
        outages = response.json();
    } catch (error) {
        return { kind: 'unreadable', reason: `Stoen response is not valid JSON: ${error.message}` };
    }
    if (!Array.isArray(outages)) {
        return { kind: 'unreadable', reason: 'Stoen response is not a JSON list.' };
    }
    if (outages.length === 0) return { kind: 'no-sample', reason: 'Stoen has no current planned notices in its public list.' };

    let normalizationError = null;
    let streetWithoutLocality = false;
    for (const outage of outages) {
        const addresses = Array.isArray(outage?.addresses) ? outage.addresses : [];
        const address = addresses.find((entry) => explicitStreet(entry));
        if (!address) continue;
        const locality = explicitLocality(outage, address);
        if (!locality) {
            streetWithoutLocality = true;
            continue;
        }

        const sourceStartRaw = clean(outage.outageStart);
        const sourceEndRaw = clean(outage.outageEnd);
        if (!sourceStartRaw || !sourceEndRaw) continue;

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
                noticeKey: `stoen:${String(outage.id ?? `${start.instant}:${explicitStreet(address)}`)}`,
                locality,
                street: explicitStreet(address),
                sourceMessage: clean(outage.comment),
                sourceStartRaw,
                sourceEndRaw,
                sourceStart: start.instant,
                sourceEnd: end.instant,
                sourceEvidence: makeEvidence(apiUrl, response.snapshot),
            },
        };
    }

    if (normalizationError) {
        return { kind: 'unreadable', reason: `Stoen notice has an unsupported explicit interval: ${normalizationError.message}` };
    }
    if (streetWithoutLocality) {
        return { kind: 'no-sample', reason: 'Stoen lists streets without an explicit locality, so no locality was inferred for the test address.' };
    }
    return { kind: 'no-sample', reason: 'Stoen has no current notice with a locality, street, and explicit start and end times.' };
}
