import { normalizeDateTime } from '../lib/time.mjs';

function formatInZone(value, timeZone) {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA-u-ca-gregory-nu-latn', {
        timeZone,
        year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit',
        hourCycle: 'h23',
    }).formatToParts(value).filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]));
    return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`;
}

function makeEvidence(url, snapshot) {
    const actualUrl = snapshot?.requestedUrl ?? url;
    if (snapshot?.savedPath) return { url: actualUrl, snapshotPath: snapshot.savedPath };
    return {
        url: actualUrl,
        missingCopyReason: snapshot?.captureError ?? 'The response copy was not saved by the source reader.',
    };
}

function firstAddressWithLocalityAndStreet(outage) {
    for (const address of Array.isArray(outage?.addresses) ? outage.addresses : []) {
        const locality = String(address?.teryt?.cityName ?? '').trim();
        const street = String(address?.teryt?.streetName ?? '').trim();
        if (locality && street) return { locality, street };
    }
    return null;
}

export async function readCurrentSample(context) {
    const timeZone = context.definition.timeZone;
    const now = new Date();
    const from = formatInZone(now, timeZone);
    const to = formatInZone(new Date(now.getTime() + (30 * 24 * 60 * 60 * 1000)), timeZone);
    const url = new URL(context.definition.sourceUrl);
    url.searchParams.set('startAtTo', to);
    url.searchParams.set('stopAtFrom', from);

    let response;
    try {
        response = await context.fetchSource(url.toString(), {
            headers: { accept: 'application/json', connection: 'close' },
        });
    } catch (error) {
        return { kind: 'unreadable', reason: `PGE outage-list request failed: ${error.message}` };
    }
    if (!response.ok) {
        return { kind: 'unreadable', reason: `PGE outage list returned HTTP ${response.snapshot?.httpStatus ?? 'error'}.` };
    }

    let outages;
    try {
        outages = response.json();
    } catch (error) {
        return { kind: 'unreadable', reason: `PGE outage response is not valid JSON: ${error.message}` };
    }
    if (!Array.isArray(outages)) {
        return { kind: 'unreadable', reason: 'PGE outage response is not a JSON list.' };
    }
    if (outages.length === 0) return { kind: 'no-sample', reason: 'PGE has no outages in the current 30-day public-list window.' };

    let normalizationError = null;
    for (const outage of outages) {
        if (!outage || outage.revoked === true) continue;
        const address = firstAddressWithLocalityAndStreet(outage);
        const startRaw = typeof outage.startAt === 'string' ? outage.startAt.trim() : '';
        const endRaw = typeof outage.stopAt === 'string' ? outage.stopAt.trim() : '';
        if (!address || !startRaw || !endRaw) continue;

        let start;
        let end;
        try {
            start = normalizeDateTime(startRaw, { timeZone });
            end = normalizeDateTime(endRaw, { timeZone });
        } catch (error) {
            normalizationError = error;
            continue;
        }
        if (end.epochMs <= Date.now()) continue;

        return {
            kind: 'sample',
            sample: {
                noticeKey: `pge:${String(outage.id ?? `${start.instant}:${address.street}`)}`,
                locality: address.locality,
                street: address.street,
                sourceMessage: String(outage.description ?? ''),
                sourceStartRaw: startRaw,
                sourceEndRaw: endRaw,
                sourceStart: start.instant,
                sourceEnd: end.instant,
                sourceEvidence: makeEvidence(url.toString(), response.snapshot),
            },
        };
    }

    if (normalizationError) {
        return { kind: 'unreadable', reason: `PGE notice has an unsupported explicit interval: ${normalizationError.message}` };
    }
    return { kind: 'no-sample', reason: 'PGE entries do not include a current unrevoked notice with a locality, street, and explicit interval.' };
}
