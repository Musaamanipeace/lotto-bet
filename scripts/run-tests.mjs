import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import ts from 'typescript';

const ROOT = process.cwd();
const SRC_DIR = path.join(ROOT, 'src');
const TESTS_DIR = path.join(ROOT, 'tests');
const OUT_DIR = path.join(ROOT, '.tmp-tests');

if (fs.existsSync(OUT_DIR)) {
  fs.rmSync(OUT_DIR, { recursive: true, force: true });
}
fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(path.join(OUT_DIR, 'package.json'), JSON.stringify({ type: 'commonjs' }), 'utf8');

function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files = [];
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) files.push(...walk(full));
    else if (e.isFile() && /\.(ts|tsx|json)$/.test(e.name) && !e.name.endsWith('.d.ts')) {
      files.push(full);
    }
  }
  return files;
}

const sourceFiles = [...walk(SRC_DIR), ...walk(TESTS_DIR)];
const emittedTests = [];

for (const file of sourceFiles) {
  const rel = path.relative(ROOT, file);
  if (file.endsWith('.json')) {
    const jsonOut = path.join(OUT_DIR, rel);
    fs.mkdirSync(path.dirname(jsonOut), { recursive: true });
    fs.copyFileSync(file, jsonOut);
    continue;
  }
  const outRel = rel.replace(/\.(ts|tsx)$/, '.js');
  const outPath = path.join(OUT_DIR, outRel);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });

  const raw = fs.readFileSync(file, 'utf8');
  const transpiled = ts.transpileModule(raw, {
    fileName: file,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
      resolveJsonModule: true,
      allowJs: true,
      skipLibCheck: true,
    },
  });

  // Rewrite `@/` imports relative to OUT_DIR/src
  let code = transpiled.outputText;
  const outDirOfFile = path.dirname(outPath);
  const targetSrc = path.join(OUT_DIR, 'src');
  code = code.replace(/require\(["']@\/([^"']+)["']\)/g, (_m, sub) => {
    let relToSrc = path.relative(outDirOfFile, path.join(targetSrc, sub)).replace(/\\/g, '/');
    if (!relToSrc.startsWith('.')) relToSrc = './' + relToSrc;
    return `require("${relToSrc}")`;
  });

  fs.writeFileSync(outPath, code, 'utf8');
  if (rel.startsWith('tests' + path.sep) && /\.test\.(ts|tsx)$/.test(file)) {
    emittedTests.push(outPath);
  }
}

if (emittedTests.length === 0) {
  console.log('0 test files found in tests/. Baseline check OK.');
  process.exit(0);
}

try {
  execFileSync(process.execPath, ['--test', ...emittedTests], { stdio: 'inherit' });
} catch (err) {
  process.exit(err.status || 1);
}
