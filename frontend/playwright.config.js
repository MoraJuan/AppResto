import { defineConfig, devices } from '@playwright/test';
export default defineConfig({
    testDir: './tests',
    fullyParallel: false,
    workers: 1,
    retries: 0,
    timeout: 60_000,
    expect: { timeout: 10_000 },
    globalSetup: './tests/setup.ts',
    globalTeardown: './tests/teardown.ts',
    reporter: [['list'], ['html', { open: 'never' }]],
    use: { baseURL: 'http://127.0.0.1:5174', trace: 'retain-on-failure', screenshot: 'only-on-failure' },
    projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
    webServer: {
        command: 'npm run dev -- --port 5174',
        url: 'http://127.0.0.1:5174',
        reuseExistingServer: false,
        env: { API_PROXY_TARGET: 'http://127.0.0.1:18080' },
    },
});
