const ISO_DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{1,2})[:.](\d{2})(?::(\d{2})(?:[.,](\d{1,3}))?)?(Z|[+-]\d{2}:\d{2})?$/i;
const NUMERIC_DATE_TIME = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})\s*(?:r\.?\s*)?[,:]?\s+(\d{1,2})[:.](\d{2})(?::(\d{2}))?$/i;
const POLISH_MONTH_DATE_TIME = /^(\d{1,2})\s+([\p{L}]+)\s+(\d{4})\s*(?:r\.?\s*)?[,:]?\s+(\d{1,2})[:.](\d{2})(?::(\d{2}))?$/iu;

const POLISH_MONTHS = new Map([
    ['styczen', 1], ['stycznia', 1],
    ['luty', 2], ['lutego', 2],
    ['marzec', 3], ['marca', 3],
    ['kwiecien', 4], ['kwietnia', 4],
    ['maj', 5], ['maja', 5],
    ['czerwiec', 6], ['czerwca', 6],
    ['lipiec', 7], ['lipca', 7],
    ['sierpien', 8], ['sierpnia', 8],
    ['wrzesien', 9], ['wrzesnia', 9],
    ['pazdziernik', 10], ['pazdziernika', 10],
    ['listopad', 11], ['listopada', 11],
    ['grudzien', 12], ['grudnia', 12],
]);

function normalizeMonthName(value) {
    return value.toLocaleLowerCase('pl-PL').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function inferPrecision(hasSeconds, fraction = null) {
    if (fraction) return 'millisecond';
    return hasSeconds ? 'second' : 'minute';
}

function validatePrecision(precision) {
    if (!['minute', 'second', 'millisecond'].includes(precision)) {
        throw new TypeError('precision must be minute, second, or millisecond');
    }
    return precision;
}

function makeParts({ year, month, day, hour, minute, second = 0, millisecond = 0 }) {
    const parts = { year, month, day, hour, minute, second, millisecond };
    for (const [name, value] of Object.entries(parts)) {
        if (!Number.isInteger(value)) throw new TypeError(`${name} must be an integer`);
    }
    const epoch = Date.UTC(year, month - 1, day, hour, minute, second, millisecond);
    const check = new Date(epoch);
    if (check.getUTCFullYear() !== year
        || check.getUTCMonth() + 1 !== month
        || check.getUTCDate() !== day
        || hour < 0 || hour > 23
        || minute < 0 || minute > 59
        || second < 0 || second > 59
        || millisecond < 0 || millisecond > 999) {
        throw new RangeError('date/time components are outside their valid ranges');
    }
    return { ...parts, wallEpoch: epoch };
}

function parseRawDateTime(rawValue) {
    if (typeof rawValue !== 'string' || rawValue.trim() === '') {
        throw new TypeError('date/time value must be a non-empty string');
    }
    const value = rawValue.replace(/[\u00a0\u202f]/g, ' ').trim().replace(/\s+/g, ' ');

    let match = value.match(ISO_DATE_TIME);
    if (match) {
        const fraction = match[7] ?? null;
        return {
            parts: makeParts({
                year: Number(match[1]), month: Number(match[2]), day: Number(match[3]),
                hour: Number(match[4]), minute: Number(match[5]), second: Number(match[6] ?? 0),
                millisecond: fraction ? Number(fraction.padEnd(3, '0')) : 0,
            }),
            explicitOffset: match[8] ?? null,
            precision: inferPrecision(Boolean(match[6]), fraction),
        };
    }

    match = value.match(NUMERIC_DATE_TIME);
    if (match) {
        return {
            parts: makeParts({
                year: Number(match[3]), month: Number(match[2]), day: Number(match[1]),
                hour: Number(match[4]), minute: Number(match[5]), second: Number(match[6] ?? 0),
            }),
            explicitOffset: null,
            precision: inferPrecision(Boolean(match[6])),
        };
    }

    match = value.match(POLISH_MONTH_DATE_TIME);
    if (match) {
        const month = POLISH_MONTHS.get(normalizeMonthName(match[2]));
        if (!month) throw new RangeError(`unsupported Polish month name: ${match[2]}`);
        return {
            parts: makeParts({
                year: Number(match[3]), month, day: Number(match[1]),
                hour: Number(match[4]), minute: Number(match[5]), second: Number(match[6] ?? 0),
            }),
            explicitOffset: null,
            precision: inferPrecision(Boolean(match[6])),
        };
    }

    if (/^\d{1,2}[./-]\d{1,2}(?:[\s,]|$)/.test(value)) {
        throw new TypeError('date/time value is missing an explicit year');
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        throw new TypeError('date/time value is missing an explicit time');
    }
    throw new TypeError(`unsupported date/time format: ${rawValue}`);
}

function zonedParts(epochMs, timeZone) {
    let formatter;
    try {
        formatter = new Intl.DateTimeFormat('en-US-u-ca-gregory-nu-latn', {
            timeZone,
            year: 'numeric', month: '2-digit', day: '2-digit',
            hour: '2-digit', minute: '2-digit', second: '2-digit',
            hourCycle: 'h23',
        });
    } catch {
        throw new RangeError(`unsupported time zone: ${timeZone}`);
    }
    const values = Object.fromEntries(formatter.formatToParts(new Date(epochMs))
        .filter((part) => part.type !== 'literal')
        .map((part) => [part.type, Number(part.value)]));
    return {
        year: values.year,
        month: values.month,
        day: values.day,
        hour: values.hour,
        minute: values.minute,
        second: values.second,
    };
}

function sameWallTime(a, b) {
    return a.year === b.year && a.month === b.month && a.day === b.day
        && a.hour === b.hour && a.minute === b.minute && a.second === b.second;
}

function resolveLocalInstant(parts, timeZone) {
    if (typeof timeZone !== 'string' || timeZone.trim() === '') {
        throw new TypeError('timeZone is required when the source value has no explicit offset');
    }
    const offsets = new Set();
    for (let hours = -48; hours <= 48; hours += 6) {
        const probe = parts.wallEpoch + (hours * 60 * 60 * 1000);
        const local = zonedParts(probe, timeZone);
        const representedAsUtc = Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute, local.second);
        offsets.add(representedAsUtc - Math.floor(probe / 1000) * 1000);
    }

    const candidates = [...offsets]
        .map((offset) => parts.wallEpoch - offset)
        .filter((candidate) => sameWallTime(zonedParts(candidate, timeZone), parts));
    const uniqueCandidates = [...new Set(candidates)];
    if (uniqueCandidates.length === 0) {
        throw new RangeError(`local time does not exist in ${timeZone}`);
    }
    if (uniqueCandidates.length > 1) {
        throw new RangeError(`local time is ambiguous in ${timeZone}`);
    }
    return uniqueCandidates[0];
}

export function normalizeDateTime(rawValue, { timeZone, precision } = {}) {
    const parsed = parseRawDateTime(rawValue);
    const finalPrecision = validatePrecision(precision ?? parsed.precision);
    const epochMs = parsed.explicitOffset
        ? Date.parse(rawValue.replace(/\s+/g, 'T').replace(/(T\d{1,2})\.(\d{2})/u, '$1:$2'))
        : resolveLocalInstant(parsed.parts, timeZone);
    if (!Number.isFinite(epochMs)) throw new RangeError(`unable to normalize date/time: ${rawValue}`);
    return {
        instant: new Date(epochMs).toISOString(),
        epochMs,
        precision: finalPrecision,
        timeZone: parsed.explicitOffset ? 'source-offset' : timeZone,
    };
}

function atPrecision(epochMs, precision) {
    if (precision === 'minute') return Math.floor(epochMs / 60_000);
    if (precision === 'second') return Math.floor(epochMs / 1_000);
    return epochMs;
}

export function compareDateTime(expectedRaw, actualRaw, { timeZone, precision } = {}) {
    const expected = normalizeDateTime(expectedRaw, { timeZone, precision });
    const actual = normalizeDateTime(actualRaw, { timeZone, precision: precision ?? expected.precision });
    const comparisonPrecision = validatePrecision(precision ?? expected.precision);
    return {
        matches: atPrecision(expected.epochMs, comparisonPrecision) === atPrecision(actual.epochMs, comparisonPrecision),
        expected,
        actual,
        precision: comparisonPrecision,
    };
}
