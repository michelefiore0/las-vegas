import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const root = process.cwd();
const readJson = (file) => JSON.parse(readFileSync(resolve(root, file), 'utf8'));
const pkg = readJson('package.json');
const angular = readJson('angular.json');
const tsconfig = readJson('tsconfig.json');
const appConfig = readJson('tsconfig.app.json');
const project = angular.projects?.['las-vegas'];
const build = project?.architect?.build;
const errors = [];
const requiredFiles = [
  'src/main.ts', 'src/index.html', 'src/global.scss',
  'src/app/app.component.ts', 'src/app/app.routes.ts',
  'src/app/pages/home/home.component.ts',
  'src/app/pages/home/home.component.html',
  'src/app/pages/home/home.component.scss',
  'src/app/pages/table/table.component.ts',
  'src/app/pages/table/table.component.html',
  'src/app/pages/table/table.component.scss',
  'src/app/shared/components/playing-card/playing-card.component.ts',
  'src/app/shared/components/player-seat/player-seat.component.ts'
];

for (const file of requiredFiles) if (!existsSync(resolve(root, file))) errors.push(`Missing required source: ${file}`);
if (!build) errors.push('Angular build target "las-vegas" is missing.');
if (build?.builder !== '@angular/build:application') errors.push('Unexpected Angular application builder.');
if (build?.options?.tsConfig !== 'tsconfig.app.json') errors.push('Build target must use tsconfig.app.json.');
if (!build?.configurations?.production) errors.push('Production build configuration is missing.');
if (tsconfig.compilerOptions?.strict !== true) errors.push('TypeScript strict mode must remain enabled.');
if (!appConfig.files?.includes('src/main.ts')) errors.push('tsconfig.app.json must compile src/main.ts.');
for (const script of ['build:development', 'build:production', 'check:config', 'check:structure', 'test:ui-contract', 'verify']) {
  if (!pkg.scripts?.[script]) errors.push(`Missing npm script: ${script}`);
}

if (errors.length) {
  console.error('\nFrontend build preflight FAILED');
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}
console.log(`Frontend build preflight PASS (${requiredFiles.length} source paths, Angular config, strict TypeScript, build targets).`);
