import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

async function readJson(relativePath) {
    return JSON.parse(await readFile(path.join(repoRoot, relativePath), 'utf8'));
}

describe('provider-validation release boundary', () => {
    it('keeps live and fixture commands out of default tests, build, and release configuration', async () => {
        const packageJson = await readJson('package.json');
        const tauriConfig = await readJson('src-tauri/tauri.conf.json');
        const releaseWorkflow = await readFile(path.join(repoRoot, '.github/workflows/release.yml'), 'utf8');
        const rustEntry = await readFile(path.join(repoRoot, 'src-tauri/src/lib.rs'), 'utf8');
        const cargoManifest = await readFile(path.join(repoRoot, 'src-tauri/Cargo.toml'), 'utf8');
        const featuresSection = cargoManifest.match(/\[features\]([\s\S]*?)(?:\r?\n\[|$)/)?.[1] ?? '';
        const defaultCommands = [packageJson.scripts.test, packageJson.scripts.build, packageJson.scripts['android:build']]
            .filter(Boolean)
            .join('\n');

        expect(defaultCommands).not.toContain('test:provider-validation');
        expect(releaseWorkflow).not.toContain('test:provider-validation');
        expect(JSON.stringify(tauriConfig.bundle.resources ?? {})).not.toContain('provider-validation');
        expect(JSON.stringify(tauriConfig.bundle.resources ?? {})).not.toContain('test-results');
        expect(rustEntry).toContain('#[cfg(all(feature = "provider-validation", not(mobile)))]');
        expect(featuresSection).toContain('provider-validation = []');
        expect(featuresSection).not.toMatch(/^\s*default\s*=/m);
    });

    it('keeps local validation outputs out of Git and Docker build contexts', async () => {
        const gitignore = await readFile(path.join(repoRoot, '.gitignore'), 'utf8');
        const dockerignore = await readFile(path.join(repoRoot, '.dockerignore'), 'utf8');

        expect(gitignore.split(/\r?\n/)).toContain('test-results/');
        expect(dockerignore.split(/\r?\n/)).toContain('test-results/');
        expect(dockerignore.split(/\r?\n/)).toContain('src-tauri/target_*/');
    });
});
