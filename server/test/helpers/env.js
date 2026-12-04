// Imported first by unit tests: points the database at a throwaway folder before any src module opens it.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const TEST_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'counselling-unit-'));
process.env.DATA_DIR = TEST_DATA_DIR;
process.env.JWT_SECRET = 'unit-test-secret';
process.on('exit', () => fs.rmSync(TEST_DATA_DIR, { recursive: true, force: true }));
