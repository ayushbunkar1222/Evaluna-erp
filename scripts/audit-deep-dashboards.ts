import fs from 'fs';
import path from 'path';

const appDir = path.resolve('apps/web/src/app');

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

const dashboardsDir = path.join(appDir, '(dashboards)');
const roles = fs.readdirSync(dashboardsDir);

const report: Record<string, { totalLinks: number; links: string[] }> = {};

for (const role of roles) {
  const rolePath = path.join(dashboardsDir, role);
  if (!fs.statSync(rolePath).isDirectory()) continue;
  
  const layoutPath = path.join(rolePath, 'layout.tsx');
  if (!fs.existsSync(layoutPath)) continue;
  
  const content = fs.readFileSync(layoutPath, 'utf-8');
  const hrefRegex = /href\s*[:=]\s*["'](\/[a-zA-Z0-9_\-\/]+)["']/g;
  let match;
  const links: string[] = [];
  while ((match = hrefRegex.exec(content)) !== null) {
    links.push(match[1]);
  }
  
  report[role] = {
    totalLinks: links.length,
    links: Array.from(new Set(links))
  };
}

console.log('=== DETAILED REPORT FOR ALL DASHBOARDS ===');
let grandTotal = 0;
let allPassed = true;

for (const [role, data] of Object.entries(report)) {
  console.log(`\n📊 Dashboard Role: [${role.toUpperCase()}] (${data.links.length} menu items)`);
  for (const l of data.links) {
    const exists = checkRouteExists(l);
    if (!exists) {
      console.log(`   ❌ BROKEN: ${l}`);
      allPassed = false;
    } else {
      console.log(`   ✅ OK: ${l}`);
    }
    grandTotal++;
  }
}

console.log(`\n========================================`);
console.log(`Total Dashboard Menu Links Checked: ${grandTotal}`);
console.log(`Overall Health: ${allPassed ? '100% HEALTHY (0 Broken Links)' : 'ERRORS FOUND'}`);
