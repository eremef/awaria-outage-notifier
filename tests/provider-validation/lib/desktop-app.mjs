import { execFile, spawn as nodeSpawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { promisify } from 'node:util';
import { chromium } from 'playwright';

const execFileAsync = promisify(execFile);

export function buildTauriConfigOverlay(runDirectory) {
    if (typeof runDirectory !== 'string' || !path.isAbsolute(runDirectory)) {
        throw new TypeError('runDirectory must be an absolute path');
    }
    return {
        bundle: {
            active: false,
        },
    };
}

export async function writeTauriConfigOverlay(runDirectory) {
    const absoluteRunDirectory = path.resolve(runDirectory);
    await mkdir(absoluteRunDirectory, { recursive: true });
    const configPath = path.join(absoluteRunDirectory, 'tauri-validation-config.json');
    await writeFile(configPath, `${JSON.stringify(buildTauriConfigOverlay(absoluteRunDirectory), null, 2)}\n`, 'utf8');
    return configPath;
}

export async function findAvailableDebugPort() {
    const server = net.createServer();
    await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
    });
    const { port } = server.address();
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    return port;
}

function appendWebViewDebugPort(environment, port) {
    const existing = environment.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS?.trim();
    const debugArgument = `--remote-debugging-port=${port}`;
    return existing ? `${existing} ${debugArgument}` : debugArgument;
}

function waitForExit(childProcess, timeoutMs) {
    if (childProcess.exitCode != null || childProcess.signalCode != null) return Promise.resolve();
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            cleanup();
            reject(new Error(`Tauri dev process did not exit within ${timeoutMs}ms`));
        }, timeoutMs);
        const onExit = () => {
            cleanup();
            resolve();
        };
        const onError = (error) => {
            cleanup();
            reject(error);
        };
        const cleanup = () => {
            clearTimeout(timer);
            childProcess.off('exit', onExit);
            childProcess.off('error', onError);
        };
        childProcess.once('exit', onExit);
        childProcess.once('error', onError);
    });
}

function drainChildOutput(childProcess, maxCharacters = 200_000) {
    const captured = { stdout: '', stderr: '' };
    for (const [name, stream] of [['stdout', childProcess.stdout], ['stderr', childProcess.stderr]]) {
        stream?.on('data', (chunk) => {
            captured[name] = `${captured[name]}${chunk.toString('utf8')}`.slice(-maxCharacters);
        });
    }
    const getOutput = () => ({ stdout: captured.stdout, stderr: captured.stderr });
    childProcess.getCapturedOutput = getOutput;
    return getOutput;
}

async function terminateOwnedProcess(childProcess, timeoutMs = 10_000) {
    if (!childProcess || childProcess.exitCode != null || childProcess.signalCode != null) return;
    if (process.platform === 'win32') {
        try {
            await execFileAsync('taskkill', ['/pid', String(childProcess.pid), '/t', '/f'], { timeout: timeoutMs });
        } catch (error) {
            if (childProcess.exitCode == null && childProcess.signalCode == null) throw error;
        }
    } else {
        childProcess.kill('SIGTERM');
    }
    await waitForExit(childProcess, timeoutMs).catch(async (error) => {
        if (process.platform !== 'win32') childProcess.kill('SIGKILL');
        throw error;
    });
}

export async function startDesktopApp({
    repoRoot,
    runDirectory,
    port,
    environment = process.env,
    spawnImpl = nodeSpawn,
} = {}) {
    if (typeof repoRoot !== 'string' || !path.isAbsolute(repoRoot)) {
        throw new TypeError('repoRoot must be an absolute path');
    }
    if (typeof runDirectory !== 'string' || !path.isAbsolute(runDirectory)) {
        throw new TypeError('runDirectory must be an absolute path');
    }

    const absoluteRunDirectory = path.resolve(runDirectory);
    const configPath = await writeTauriConfigOverlay(absoluteRunDirectory);
    const debugPort = port ?? await findAvailableDebugPort();
    const env = {
        ...environment,
        AWARIA_PROVIDER_VALIDATION_APP_DATA_DIR: path.join(absoluteRunDirectory, 'app-data'),
        CARGO_TARGET_DIR: path.join(repoRoot, 'src-tauri', 'target_provider_validation_desktop'),
        WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: appendWebViewDebugPort(environment, debugPort),
    };
    const tauriCliPath = path.join(repoRoot, 'node_modules', '@tauri-apps', 'cli', 'tauri.js');
    const childProcess = spawnImpl(process.execPath, [tauriCliPath, 'dev', '--features', 'provider-validation', '--config', configPath], {
        cwd: repoRoot,
        env,
        shell: false,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    const getChildOutput = drainChildOutput(childProcess);

    await new Promise((resolve, reject) => {
        const onSpawn = () => {
            childProcess.off('error', onError);
            resolve();
        };
        const onError = (error) => {
            childProcess.off('spawn', onSpawn);
            reject(error);
        };
        childProcess.once('spawn', onSpawn);
        childProcess.once('error', onError);
    });

    return {
        process: childProcess,
        debugPort,
        configPath,
        runDirectory: absoluteRunDirectory,
        appDataRoot: env.AWARIA_PROVIDER_VALIDATION_APP_DATA_DIR,
        getChildOutput,
        async stop() {
            await terminateOwnedProcess(childProcess);
        },
    };
}

export async function connectToDesktopWebView({
    debugPort,
    childProcess,
    timeoutMs = 120_000,
    chromiumImpl = chromium,
} = {}) {
    if (!Number.isInteger(debugPort) || debugPort < 1 || debugPort > 65535) {
        throw new TypeError('debugPort must be a valid TCP port');
    }
    const deadline = Date.now() + timeoutMs;
    let lastError;
    let browser;

    while (Date.now() < deadline) {
        if (childProcess?.exitCode != null) {
            const output = childProcess.getCapturedOutput?.() ?? {};
            const tail = [output.stdout, output.stderr].filter(Boolean).join('\n').slice(-8_000);
            throw new Error(`Tauri dev process exited before WebView readiness (exit ${childProcess.exitCode})${tail ? `\n${tail}` : ''}`);
        }
        try {
            browser = await chromiumImpl.connectOverCDP(`http://127.0.0.1:${debugPort}`, { timeout: 1_000 });
            for (const context of browser.contexts()) {
                for (const page of context.pages()) {
                    if (page.url() === 'about:blank' || page.url().includes('devtools')) continue;
                    try {
                        await page.waitForFunction(
                            () => document.readyState === 'complete' && typeof window.__TAURI__?.core?.invoke === 'function',
                            null,
                            { timeout: 2_000 },
                        );
                        return { browser, page };
                    } catch (error) {
                        lastError = error;
                    }
                }
            }
            await browser.close().catch(() => {});
            browser = undefined;
        } catch (error) {
            lastError = error;
            if (browser) await browser.close().catch(() => {});
            browser = undefined;
        }
        await new Promise((resolve) => setTimeout(resolve, 500));
    }

    throw new Error(`Tauri WebView did not become ready on port ${debugPort}: ${lastError?.message ?? 'timed out'}`);
}
