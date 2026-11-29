import { plainText, readHtmlList } from './heating-common.mjs';
import { normalizeDateTime } from '../lib/time.mjs';

const OUTAGE_DATE_CONFLICT = /\bw\s+dniu\s+(\d{1,2}[./-]\d{1,2}[./-]\d{4})\s*r?\.?[\s\S]{0,220}?\bw\s+związku\s+z\s+powyższym\s+w\s+dniu\s+(\d{1,2}[./-]\d{1,2}[./-]\d{4})\s*r?\.?[\s\S]{0,100}?od\s+godz/iu;

export async function readCurrentSample(context) {
    const { providerId, sourceUrl } = context.definition;
    let initialResponse;
    try {
        initialResponse = await context.fetchSource(sourceUrl, {
            saveCapture: true,
            headers: { accept: 'text/html, application/xhtml+xml' },
        });
    } catch (error) {
        return { kind: 'unreadable', reason: `${providerId}: ${error.message}` };
    }

    const sourceText = plainText(initialResponse.text ?? '');
    const conflict = sourceText.match(OUTAGE_DATE_CONFLICT);
    if (conflict && conflict[1] !== conflict[2]) {
        const timeRange = sourceText.slice(conflict.index).match(
            /\bod\s+(?:godzin(?:a|y)?\.?\s*)?(\d{1,2}[:.]\d{2})[\s\S]{0,100}?\bdo\s+(?:godzin(?:a|y)?\.?\s*)?(\d{1,2}[:.]\d{2})/iu,
        );
        if (timeRange) {
            const timeZone = context.definition.timeZone || 'Europe/Warsaw';
            const candidateEndEpochs = [conflict[1], conflict[2]].map((date) => {
                try {
                    const start = normalizeDateTime(`${date} ${timeRange[1]}`, { timeZone });
                    const end = normalizeDateTime(`${date} ${timeRange[2]}`, { timeZone });
                    return end.epochMs <= start.epochMs ? end.epochMs + (24 * 60 * 60 * 1000) : end.epochMs;
                } catch {
                    return Number.POSITIVE_INFINITY;
                }
            });
            if (candidateEndEpochs.every((end) => end <= Date.now())) {
                return {
                    kind: 'no-sample',
                    reason: 'Conflicting date variants refer only to intervals that have already ended; no qualifying current notice remains.',
                };
            }
        }
        return {
            kind: 'unreadable',
            reason: `MEC Koszalin notice contains conflicting outage dates ${conflict[1]} and ${conflict[2]}; refusing to infer which date is correct.`,
        };
    }

    const cachedSourceContext = {
        ...context,
        async fetchSource(url, options) {
            if (String(url) === String(sourceUrl)) return initialResponse;
            return context.fetchSource(url, options);
        },
    };

    return readHtmlList(cachedSourceContext, {
        defaultLocality: 'Koszalin',
        knownLocalities: ['Koszalin', 'Sianów'],
        maxArticlePages: 12,
    });
}
