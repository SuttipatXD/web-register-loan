import { defineConfig } from '@playwright/test';
import base from './playwright.config';

// Temporary: same as the main config, plus a screenshot of every test at its end.
export default defineConfig({ ...base, use: { ...base.use, screenshot: 'on' } });
