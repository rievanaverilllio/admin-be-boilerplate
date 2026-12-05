/**
 * Mengekspor Katalog Error Code kanonik ke `docs/error-catalog.json`
 * agar Next.js BFF dan CI dapat memverifikasi konsistensi kode error secara otomatis
 * (Specification Part 6 — BE-L2 & BE-L11).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ALL_ERROR_CODES, ERROR_CATALOG } from '../dist/common/errors/error-codes.js';
import { EventCode } from '../dist/common/constants/event-codes.constants.js';

const docsDir = resolve(import.meta.dirname, '..', 'docs');
mkdirSync(docsDir, { recursive: true });

const payload = {
  schemaVersion: '1.4.1',
  sourceOfTruth: 'src/common/errors/error-codes.ts',
  errorCodes: ALL_ERROR_CODES,
  catalog: ERROR_CATALOG,
  eventCodes: Object.values(EventCode),
};

const outputPath = resolve(docsDir, 'error-catalog.json');
writeFileSync(outputPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
process.stdout.write(
  `Error catalog JSON (${ALL_ERROR_CODES.length} codes) exported to ${outputPath}\n`,
);
