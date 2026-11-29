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

const brokenByRole: Record<string, string[]> = {};

for (const role of roles) {
  const rolePath = path.join(dashboardsDir, role);
  if (!fs.statSync(rolePath).isDirectory()) continue;
  
  const layoutPath = path.join(rolePath, 'layout.tsx');
  if (!fs.existsSync(layoutPath)) continue;
  
  const content = fs.readFileSync(layoutPath, 'utf-8');
  const hrefRegex = /href\s*[:=]\s*["'](\/[a-zA-Z0-9_\-\/]+)["']/g;
  let match;
  const broken: string[] = [];
  while ((match = hrefRegex.exec(content)) !== null) {
    const link = match[1];
    if (!checkRouteExists(link)) {
      broken.push(link);
    }
  }
  if (broken.length > 0) {
    brokenByRole[role] = broken;
  }
}

console.log('Broken Sidebar Links by Dashboard Role:');
console.log(JSON.stringify(brokenByRole, null, 2));
