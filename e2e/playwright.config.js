import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  timeout: 90_000,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:4100', channel: process.env.PW_CHANNEL, trace: 'retain-on-failure', permissions: ['microphone'],
    launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } },
  projects: [{ name: 'phone', use: { ...devices['Pixel 7'] } }],
  webServer: { command: 'node server.js', url: 'http://localhost:4100/api/health', timeout: 600_000, reuseExistingServer: false },
});
