import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

function escapeCell(value) {
    return String(value ?? '—')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/\|/g, '&#124;')
        .replace(/\r?\n/g, '<br>');
}

function escapeUrl(value) {
    return encodeURI(String(value ?? '')).replace(/\)/g, '%29');
}

function interval(rawStart, rawEnd, normalizedStart, normalizedEnd) {
    const raw = `${escapeCell(rawStart)} → ${escapeCell(rawEnd)}`;
    const normalized = normalizedStart || normalizedEnd
        ? `<br>Normalized: ${escapeCell(normalizedStart)} → ${escapeCell(normalizedEnd)}`
        : '';
    return `${raw}${normalized}`;
}

function sourceReference(result) {
    const sampleEvidence = result.sample?.sourceEvidence;
    const snapshot = result.evidence?.find((item) => item.requestedUrl === sampleEvidence?.url)
        ?? result.evidence?.[0];
    const url = sampleEvidence?.url ?? snapshot?.requestedUrl;
    const lines = [];
    if (url) lines.push(`[${escapeCell(url)}](${escapeUrl(url)})`);
    if (snapshot?.retrievedAt) lines.push(`Retrieved ${escapeCell(snapshot.retrievedAt)}`);
    if (snapshot?.httpStatus != null) lines.push(`HTTP ${snapshot.httpStatus}`);
    if (sampleEvidence?.snapshotPath) {
        lines.push(`Capture: \`${escapeCell(sampleEvidence.snapshotPath)}\``);
    } else if (sampleEvidence?.missingCopyReason) {
        lines.push(`No copy: ${escapeCell(sampleEvidence.missingCopyReason)}`);
    } else if (snapshot?.captureError) {
        lines.push(`No copy: ${escapeCell(snapshot.captureError)}`);
    }
    const hash = snapshot?.sha256 ?? sampleEvidence?.sha256;
    if (hash) lines.push(`SHA-256: \`${hash}\``);
    return lines.length ? lines.join('<br>') : '—';
}

function appInterval(alert) {
    return alert
        ? `${escapeCell(alert.startDate)} → ${escapeCell(alert.endDate)}`
        : 'No corresponding Awaria alert';
}

function appFreshness(alert) {
    if (!alert) return '—';
    return `stale=${Boolean(alert.is_stale)}; offline=${Boolean(alert.is_offline)}`;
}

function providerSection(result) {
    const sample = result.sample;
    const appAlert = result.appAlert;
    const sourceMessage = sample ? escapeCell(sample.sourceMessage) : '—';
    const appMessage = appAlert ? escapeCell(appAlert.message) : 'No corresponding Awaria alert';
    const sampleAddress = sample ? `${sample.locality} — ${sample.street}` : '—';
    const sourceTimes = sample
        ? interval(sample.sourceStartRaw, sample.sourceEndRaw, sample.sourceStart, sample.sourceEnd)
        : '—';
    const appTimes = appInterval(appAlert);
    const localityBasis = sample?.localityIsProviderScoped == null
        ? 'not recorded'
        : sample.localityIsProviderScoped ? 'provider-scoped locality' : 'notice-derived locality';
    const addressMatch = appAlert
        ? `addressIndex=${appAlert.addressIndex ?? '—'}; isLocal=${appAlert.isLocal ?? '—'}`
        : '—';

    return [
        `### ${result.status} — ${escapeCell(result.providerName)} (\`${escapeCell(result.providerId)}\`)`,
        '',
        `- **Stage**: ${escapeCell(result.stage)}`,
        `- **Reason**: ${escapeCell(result.reason)}`,
        `- **Sample**: ${escapeCell(sampleAddress)}`,
        `- **Source evidence**: ${sourceReference(result)}`,
        '',
        '| Field | Provider source | Awaria |',
        '|---|---|---|',
        `| Outage interval | ${sourceTimes} | ${appTimes} |`,
        `| Message | **Provider message**<br>${sourceMessage} | **Awaria message**<br>${appMessage} |`,
        `| Locality basis | ${escapeCell(localityBasis)} | — |`,
        `| Address match | ${escapeCell(sampleAddress)} | ${escapeCell(addressMatch)} |`,
        `| Freshness | Current source capture | ${escapeCell(appFreshness(appAlert))} |`,
        '',
    ].join('\n');
}

export function renderMarkdownReport(run) {
    const summary = run.summary ?? {};
    const details = (run.results ?? []).map(providerSection).join('\n');
    return [
        '# Provider Outage Validation Report',
        '',
        `- **Run ID**: \`${escapeCell(run.runId)}\``,
        `- **Started**: ${escapeCell(run.startedAt)}`,
        `- **Finished**: ${escapeCell(run.finishedAt)}`,
        `- **Status**: ${run.completed ? 'COMPLETED' : 'INCOMPLETE'}`,
        `- **Awaria version**: ${escapeCell(run.appVersion)}`,
        `- **Build ID**: ${escapeCell(run.buildId)}`,
        '',
        '## Summary',
        '',
        `- PASS: ${summary.PASS ?? 0}`,
        `- FAIL: ${summary.FAIL ?? 0}`,
        `- UNRECOGNIZED: ${summary.UNRECOGNIZED ?? 0}`,
        `- SKIPPED: ${summary.SKIPPED ?? 0}`,
        `- EXCLUDED: ${summary.EXCLUDED ?? 0}`,
        '',
        '## Provider Results',
        '',
        details || 'No provider results were recorded.',
    ].join('\n');
}

export async function writeMarkdownReport(runDirectory, run) {
    if (!path.isAbsolute(runDirectory)) throw new TypeError('runDirectory must be absolute');
    await mkdir(runDirectory, { recursive: true });
    const reportPath = path.join(runDirectory, 'report.md');
    await writeFile(reportPath, `${renderMarkdownReport(run)}\n`, 'utf8');
    return reportPath;
}
