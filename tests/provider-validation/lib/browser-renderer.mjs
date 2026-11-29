import { chromium } from 'playwright';

async function selectPsgState(page, state) {
    const selector = state === 'active' ? '#checkbox0' : '#checkbox1';
    const control = page.locator(selector);
    if (await control.count() === 0) {
        throw new Error(`PSG ${state} state control ${selector} was not found.`);
    }
    if (!(await control.isChecked())) {
        // PSG overlays the filter controls with a body-level click handler;
        // invoking the radio's DOM click preserves its input/change events.
        await control.evaluate((element) => element.click());
    }
}

export async function launchSourceBrowser({ context, chromiumImpl = chromium, channel = 'msedge', headless = true } = {}) {
    let browser;
    let browserContext = context;
    let ownsBrowser = false;
    let ownsContext = false;
    if (!browserContext) {
        browser = await chromiumImpl.launch({ channel, headless });
        ownsBrowser = true;
        browserContext = await browser.newContext({ locale: 'pl-PL', timezoneId: 'Europe/Warsaw' });
        ownsContext = true;
    }
    let closed = false;
    const openPages = new Set();

    return {
        async renderPage(url, options = {}) {
            if (closed) throw new Error('source browser is closed');
            const page = await browserContext.newPage();
            openPages.add(page);
            try {
                const response = await page.goto(url, {
                    waitUntil: 'domcontentloaded',
                    timeout: options.timeoutMs ?? 30_000,
                });
                if (options.state === 'active' || options.state === 'planned') {
                    await selectPsgState(page, options.state);
                }
                await page.waitForLoadState('networkidle', { timeout: options.networkIdleTimeoutMs ?? 5_000 })
                    .catch(() => {});
                const settleMs = options.settleMs ?? 300;
                if (settleMs > 0) await page.waitForTimeout(settleMs);
                const headers = response ? await response.allHeaders() : {};
                return {
                    requestedUrl: String(url),
                    url: page.url(),
                    status: response?.status() ?? null,
                    contentType: headers['content-type'] ?? 'text/html; charset=utf-8',
                    retrievedAt: new Date().toISOString(),
                    html: await page.content(),
                };
            } finally {
                await page.close().catch(() => {});
                openPages.delete(page);
            }
        },
        async close() {
            if (closed) return;
            closed = true;
            await Promise.all([...openPages].map((page) => page.close().catch(() => {})));
            if (ownsContext) await browserContext.close().catch(() => {});
            if (ownsBrowser) await browser.close().catch(() => {});
        },
    };
}
