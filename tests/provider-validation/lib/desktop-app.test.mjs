import { EventEmitter } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildTauriConfigOverlay, connectToDesktopWebView, startDesktopApp, writeTauriConfigOverlay } from './desktop-app.mjs';

const temporaryDirectories = [];

async function makeRunDirectory() {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'awaria-desktop-test-'));
    temporaryDirectories.push(directory);
    return directory;
}

afterEach(async () => {
    await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe('isolated Tauri desktop config', () => {
    it('does not pass unsupported app-directory properties through the older CLI schema and disables bundles', async () => {
        const runDirectory = await makeRunDirectory();
        const overlay = buildTauriConfigOverlay(runDirectory);

        expect(overlay.bundle.active).toBe(false);
        expect(overlay.app).toBeUndefined();
    });

    it('writes the overlay under the ignored per-run evidence directory', async () => {
        const runDirectory = await makeRunDirectory();
        const configPath = await writeTauriConfigOverlay(runDirectory);
        const overlay = JSON.parse(await readFile(configPath, 'utf8'));

        expect(path.dirname(configPath)).toBe(runDirectory);
        expect(overlay.app).toBeUndefined();
        expect(overlay.bundle.active).toBe(false);
    });

    it('passes a per-run app-data override through the dev-only Cargo feature', async () => {
        const runDirectory = await makeRunDirectory();
        let captured;
        const spawnImpl = (command, args, options) => {
            captured = { command, args, options };
            const child = new EventEmitter();
            child.pid = 987654;
            child.exitCode = null;
            child.signalCode = null;
            child.stdout = new EventEmitter();
            child.stderr = new EventEmitter();
            setImmediate(() => child.emit('spawn'));
            return child;
        };

        const app = await startDesktopApp({
            repoRoot: path.resolve('F:/apps/awaria'),
            runDirectory,
            port: 45678,
            environment: {},
            spawnImpl,
        });

        expect(captured.command).toBe(process.execPath);
        expect(captured.args).toEqual([
            path.join(path.resolve('F:/apps/awaria'), 'node_modules', '@tauri-apps', 'cli', 'tauri.js'),
            'dev', '--features', 'provider-validation', '--config', app.configPath,
        ]);
        expect(captured.options.shell).toBe(false);
        expect(captured.options.env.AWARIA_PROVIDER_VALIDATION_APP_DATA_DIR)
            .toBe(path.join(runDirectory, 'app-data'));
        expect(captured.options.env.CARGO_TARGET_DIR)
            .toBe(path.join(path.resolve('F:/apps/awaria'), 'src-tauri', 'target_provider_validation_desktop'));
        expect(app.appDataRoot).toBe(path.join(runDirectory, 'app-data'));
        app.process.exitCode = 0;
    });

    it('waits for the Tauri bridge instead of requiring the settings button to be visible', async () => {
        const page = {
            url: () => 'tauri://localhost',
            waitForFunction: async () => {},
        };
        const browser = {
            contexts: () => [{ pages: () => [page] }],
            close: async () => {},
        };

        const connected = await connectToDesktopWebView({
            debugPort: 45678,
            childProcess: { exitCode: null },
            chromiumImpl: { connectOverCDP: async () => browser },
            timeoutMs: 100,
        });

        expect(connected.page).toBe(page);
        expect(connected.browser).toBe(browser);
    });
});
