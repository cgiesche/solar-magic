// The usage statistics (#593): what an error sends is stripped of names, paths and URLs; the buckets.
import { errorMessage, errorPlace, sessionsBucket, timeBucket, coresBucket } from '../src/ui/stats.ts';

let bad = 0;
const check = (ok: boolean, what: string) => { console.log((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) bad++; };
const eq = (a: unknown, b: unknown, what: string) => check(a === b, `${what}: ${JSON.stringify(a)}${a === b ? '' : ` (expected ${JSON.stringify(b)})`}`);

eq(errorMessage('Could not open “my hack.smc”: bad'), 'Could not open “…”: bad', 'a quoted name');
eq(errorMessage('Package "Secret Pack" failed'), 'Package “…” failed', 'a name in straight quotes');
eq(errorMessage("Cannot read properties of undefined (reading 'tiles')"), "Cannot read properties of undefined (reading 'tiles')", 'the browser\'s property name stays');
eq(errorMessage('fetch https://example.com/x?rom=a.smc failed'), 'fetch … failed', 'a URL');
eq(errorMessage('ENOENT C:\\Users\\me\\roms\\a.smc'), 'ENOENT …', 'a Windows path');
eq(errorMessage('no file /home/me/roms/a.smc here'), 'no file … here', 'a Unix path');
eq(errorMessage('x'.repeat(500)).length, 200, 'short');

eq(errorPlace('TypeError: x\n    at f (https://smw.traumwald.net/assets/main-AbC12.js:1:23456)\n    at g (…)'), 'main-AbC12.js:1:23456', 'Chrome\'s first frame');
eq(errorPlace('f@https://smw.traumwald.net/assets/main-AbC12.js:1:999\ng@x.js:2:3'), 'main-AbC12.js:1:999', 'Firefox\'s first frame');
eq(errorPlace('at f (http://localhost:5173/src/ui/app.ts?t=123:40:7)'), 'app.ts:40:7', 'a dev module with its query');
eq(errorPlace(undefined), 'unknown', 'no stack');

eq(sessionsBucket(1), '1', 'sessions 1');
eq(sessionsBucket(5), '2–5', 'sessions 5');
eq(sessionsBucket(6), '6–20', 'sessions 6');
eq(sessionsBucket(21), '21+', 'sessions 21');
eq(timeBucket(400), '<1 s', 'time 0.4 s');
eq(timeBucket(2500), '1–3 s', 'time 2.5 s');
eq(timeBucket(45000), '30 s+', 'time 45 s');
eq(coresBucket(undefined), 'unknown', 'cores unknown');
eq(coresBucket(8), '5–8', 'cores 8');
eq(coresBucket(16), '9+', 'cores 16');

if (bad) { console.log(`${bad} failed`); process.exit(1); }
console.log('all ok');
