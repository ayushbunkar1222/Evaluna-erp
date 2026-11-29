import fs from 'fs';
import path from 'path';

const appDir = path.resolve('apps/web/src/app');

function scanNavFiles(dir: string): string[] {
  const result: string[] = [];
  function walk(d: string) {
    if (!fs.existsSync(d)) return;
    for (const f of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, f.name);
      if (f.isDirectory()) {
        walk(p);
      } else if (f.name.endsWith('.tsx') || f.name.endsWith('.ts')) {
        result.push(p);
      }
    }
  }
  walk(dir);
  return result;
}

const allFiles = scanNavFiles(appDir);
const foundLinks = new Set<string>();

const hrefRegex = /href\s*[:=]\s*["'](\/[a-zA-Z0-9_\-\/]+)["']/g;

for (const file of allFiles) {
  const content = fs.readFileSync(file, 'utf-8');
  let match;
  while ((match = hrefRegex.exec(content)) !== null) {
    const href = match[1];
    if (href.startsWith('/api') || href.startsWith('/_next') || href.includes('favicon')) continue;
    foundLinks.add(href);
  }
}

function checkRouteExists(route: string): boolean {
  if (route === '/') return fs.existsSync(path.join(appDir, 'page.tsx'));
  const segments = route.split('/').filter(Boolean);
  
  function matchSegments(currentDir: string, segIndex: number): boolean {
    if (segIndex === segments.length) {
      return (
        fs.existsSync(path.join(currentDir, 'page.tsx')) ||
        fs.existsSync(path.join(currentDir, 'page.jsx')) ||
        fs.existsSync(path.join(currentDir, 'route.ts'))
      );
    }
    const target = segments[segIndex];
    if (!fs.existsSync(currentDir)) return false;
    for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        const full = path.join(currentDir, entry.name);
        if (entry.name.startsWith('(') && entry.name.endsWith(')')) {
          if (matchSegments(full, segIndex)) return true;
        } else if (entry.name === target || (entry.name.startsWith('[') && entry.name.endsWith(']'))) {
          if (matchSegments(full, segIndex + 1)) return true;
        }
      }
    }
    return false;
  }
  
  return matchSegments(appDir, 0);
}

const broken: string[] = [];
const valid: string[] = [];

for (const link of Array.from(foundLinks).sort()) {
  if (checkRouteExists(link)) {
    valid.push(link);
  } else {
    broken.push(link);
  }
}

console.log('--- VALID ROUTES (' + valid.length + ') ---');
console.log('--- BROKEN 404 ROUTES (' + broken.length + ') ---');
for (const b of broken) {
  console.log('MISSING:', b);
}
