const fs = require('fs');

function patch(file, fn) {
  const text = fs.readFileSync(file, 'utf8');
  fs.writeFileSync(file, fn(text), 'utf8');
}

patch('package.json', (t) => t.replace('"version": "1.1.10"', '"version": "1.2.0"'));
patch('package-lock.json', (t) => t.replace(/"version": "1\.1\.10"/g, '"version": "1.2.0"'));
patch('android/app/build.gradle', (t) => t.replace('versionName "1.1.10"', 'versionName "1.2.0"'));

console.log('renamed to 1.2.0');
