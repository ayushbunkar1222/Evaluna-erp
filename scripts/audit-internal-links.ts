import fs from 'fs';
import path from 'path';

const appDir = path.resolve('apps/web/src/app');

function checkRouteExists(route: string): boolean {
  if (route === '/') return fs.existsSync(path.join(appDir, 'page.tsx'));
  const cleanRoute = route.split('?')[0].split('#')[0];
  const segments = cleanRoute.split('/').filter(Boolean);
  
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

function getAllCodeFiles(dir: string): string[] {
  const res: string[] = [];
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, f.name);
    if (f.isDirectory()) {
      if (f.name !== 'node_modules' && f.name !== '.next') {
        res.push(...getAllCodeFiles(full));
      }
    } else if (f.name.endsWith('.tsx') || f.name.endsWith('.ts')) {
      res.push(full);
    }
  }
  return res;
}

const dashboardsDir = path.join(appDir, '(dashboards)');
const codeFiles = getAllCodeFiles(dashboardsDir);

const internalLinks = new Map<string, string[]>();

// Regex to capture:
// router.push('/...'), router.replace('/...'), redirect('/...'), Link href='/...', href="/..."
const linkRegex = /(?:router\.(?:push|replace)|redirect)\s*\(\s*['"`](\/[a-zA-Z0-9_\-\/]+)['"`]|(?:href\s*[:=]\s*['"`](\/[a-zA-Z0-9_\-\/]+)['"`])/g;

for (const file of codeFiles) {
  const content = fs.readFileSync(file, 'utf-8');
  let match;
  while ((match = linkRegex.exec(content)) !== null) {
    const link = match[1] || match[2];
    if (!link || link.startsWith('/api') || link.startsWith('/_next') || link.includes('favicon') || link.length < 2) continue;
    
    // Ignore external or non-route tokens
    if (link === '/login' || link === '/logout' || link === '/products') {
      // Valid public routes
    }
    
    if (!internalLinks.has(link)) {
      internalLinks.set(link, []);
    }
    const relFile = path.relative(appDir, file);
    if (!internalLinks.get(link)?.includes(relFile)) {
      internalLinks.get(link)?.push(relFile);
    }
  }
}

const missingLinks: { link: string; referencedIn: string[] }[] = [];
const verifiedLinks: string[] = [];

for (const [link, files] of internalLinks.entries()) {
  if (checkRouteExists(link)) {
    verifiedLinks.push(link);
  } else {
    missingLinks.push({ link, referencedIn: files });
  }
}

console.log('=== INTERNAL DEEP LINK AUDIT RESULT ===');
console.log(`Total Unique Internal Links (buttons, tables, router.push, redirects): ${internalLinks.size}`);
console.log(`Verified OK: ${verifiedLinks.length}`);
console.log(`Missing 404 Links: ${missingLinks.length}`);

if (missingLinks.length > 0) {
  console.log('\n❌ MISSING INTERNAL LINKS:');
  for (const m of missingLinks) {
    console.log(`- ${m.link} (referenced in: ${m.referencedIn.slice(0, 3).join(', ')})`);
  }
} else {
  console.log('\n✅ ALL INTERNAL BUTTONS, REDIRECTS, AND PAGE TRANSITIONS ARE 100% HEALTHY!');
}
