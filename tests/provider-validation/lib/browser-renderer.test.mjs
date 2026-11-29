import { describe, expect, it, vi } from 'vitest';
import { launchSourceBrowser } from './browser-renderer.mjs';

function makePage(initialState = 'active') {
    const checked = {
        '#checkbox0': initialState === 'active',
        '#checkbox1': initialState === 'planned',
    };
    const selectState = vi.fn(async (selector) => {
        for (const key of Object.keys(checked)) checked[key] = key === selector;
    });
    const page = {
        goto: vi.fn(async () => ({ status: () => 200, allHeaders: async () => ({ 'content-type': 'text/html' }) })),
        locator(selector) {
            return {
                count: async () => Object.hasOwn(checked, selector) ? 1 : 0,
                isChecked: async () => checked[selector],
                evaluate: async (callback) => callback({ click: () => selectState(selector) }),
            };
        },
        waitForLoadState: async () => {},
        waitForTimeout: async () => {},
        url: () => 'https://provider.example/current-state',
        content: async () => '<table><tr><td>source sample</td></tr></table>',
        close: vi.fn(async () => {}),
    };
    return { page, checked, selectState };
}

describe('browser-rendered source reader', () => {
    it('uses the isolated Tauri browser context and switches PSG source state', async () => {
        const { page, checked, selectState } = makePage();
        const context = { newPage: async () => page, close: vi.fn(async () => {}) };
        const renderer = await launchSourceBrowser({ context });

        const rendered = await renderer.renderPage('https://provider.example/list', { state: 'planned', settleMs: 0 });

        expect(page.goto).toHaveBeenCalledWith('https://provider.example/list', expect.any(Object));
        expect(selectState).toHaveBeenCalledTimes(1);
        expect(selectState).toHaveBeenCalledWith('#checkbox1');
        expect(checked).toEqual({ '#checkbox0': false, '#checkbox1': true });
        expect(rendered).toMatchObject({ status: 200, contentType: 'text/html', requestedUrl: 'https://provider.example/list' });
        expect(rendered.html).toContain('source sample');
        await renderer.close();
        expect(context.close).not.toHaveBeenCalled();
    });

    it('selects the active radio directly without attempting to uncheck the planned radio', async () => {
        const { page, checked, selectState } = makePage('planned');
        const context = { newPage: async () => page };
        const renderer = await launchSourceBrowser({ context });

        await renderer.renderPage('https://provider.example/list', { state: 'active', settleMs: 0 });

        expect(selectState).toHaveBeenCalledTimes(1);
        expect(selectState).toHaveBeenCalledWith('#checkbox0');
        expect(checked).toEqual({ '#checkbox0': true, '#checkbox1': false });
        await renderer.close();
    });
});
