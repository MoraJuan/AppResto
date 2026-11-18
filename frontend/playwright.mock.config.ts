import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
 testDir: './tests-mock',
 fullyParallel: false,
 workers: 1,
 timeout: 30_000,
 expect: { timeout: 8_000 },
 reporter: 'list',
 use: { baseURL: 'http://127.0.0.1:5174', trace: 'retain-on-failure', ...devices['Desktop Chrome'] },
 webServer: { command: 'npm run dev -- --port 5174', url: 'http://127.0.0.1:5174', reuseExistingServer: false },
})
