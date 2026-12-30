import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = path.join(root, '.cloudflare/output/v1/workers/default/assets');
const require = createRequire(import.meta.url);
assert.ok(fs.existsSync(path.join(output, '_headers')), 'Cloudflare build must precede static generation');
const source = fs.readFileSync(path.join(root, 'app/page.tsx'), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
const modulePath = path.join(root, '.cloudflare', 'public-home-render.cjs');
fs.writeFileSync(modulePath, compiled);
let body;
try { body = renderToStaticMarkup(React.createElement(require(modulePath).default)); }
finally { fs.unlinkSync(modulePath); }
assert.match(body, /^<main class="public-shell">/);
assert.match(body, /href="\/login"/);
assert.doesNotMatch(body, /<script|<form|<iframe/i);
const layout = ts.createSourceFile('layout.tsx', fs.readFileSync(path.join(root, 'app/layout.tsx'), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const metadataDecl = layout.statements.filter(ts.isVariableStatement).flatMap(s => [...s.declarationList.declarations]).find(d => d.name.getText(layout) === 'metadata');
assert.ok(metadataDecl?.initializer && ts.isObjectLiteralExpression(metadataDecl.initializer));
const readMeta = (key) => {
  const p = metadataDecl.initializer.properties.find(p => ts.isPropertyAssignment(p) && p.name.getText(layout) === key);
  assert.ok(p && ts.isPropertyAssignment(p) && ts.isStringLiteral(p.initializer), `Missing literal ${key}`);
  return p.initializer.text;
};
const lang = fs.readFileSync(path.join(root, 'app/layout.tsx'), 'utf8').match(/<html lang="([a-z-]+)">/)?.[1];
assert.ok(lang);
const escape = v => v.replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const html = `<!DOCTYPE html><html lang="${escape(lang)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${escape(readMeta('title'))}</title><meta name="description" content="${escape(readMeta('description'))}"><link rel="stylesheet" href="/__buildmap-static-home.css"></head><body>${body}</body></html>`;
fs.writeFileSync(path.join(output, 'index.html'), html);
fs.copyFileSync(path.join(root, 'app/globals.css'), path.join(output, '__buildmap-static-home.css'));
const headersPath = path.join(output, '_headers');
const headers = fs.readFileSync(headersPath, 'utf8');
fs.writeFileSync(headersPath, `${headers.trimEnd()}\n/\n  X-Robots-Tag: noindex, nofollow\n  Cache-Control: no-store\n  X-BuildMap-Preview: isolated-static-home\n/index.html\n  X-Robots-Tag: noindex, nofollow\n  Cache-Control: no-store\n/__buildmap-static-home.css\n  X-Robots-Tag: noindex, nofollow\n  Cache-Control: no-store\n`);
console.log(JSON.stringify({staticHomeBytes: Buffer.byteLength(html),source: 'app/page.tsx',destination: 'index.html',noScripts:true,privateRoutesGenerated:0}));

if (process.env.BUILDMAP_CONNECTED_READONLY === '1') {
  const sourceShell=path.join(root,'scripts/fast-shell');
  fs.copyFileSync(path.join(sourceShell,'index.html'),path.join(output,'fast.html'));
  fs.copyFileSync(path.join(sourceShell,'app.js'),path.join(output,'__buildmap-fast.js'));
  const extraCss=path.join(sourceShell,'styles.css');
  if(fs.existsSync(extraCss))fs.copyFileSync(extraCss,path.join(output,'__buildmap-fast.css'));
  fs.appendFileSync(headersPath,`/fast\n  X-Robots-Tag: noindex, nofollow\n  Cache-Control: no-store\n  X-BuildMap-Preview: connected-static-shell\n  Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'\n  Referrer-Policy: same-origin\n  X-Content-Type-Options: nosniff\n/fast.html\n  X-Robots-Tag: noindex, nofollow\n  Cache-Control: no-store\n/__buildmap-fast.js\n  Cache-Control: no-store\n  X-Content-Type-Options: nosniff\n/__buildmap-fast.css\n  Cache-Control: no-store\n  X-Content-Type-Options: nosniff\n`);
  console.log(JSON.stringify({staticMemberShell:true,privateDataGenerated:0,auth:'same-origin API only'}));
}
