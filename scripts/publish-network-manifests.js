#!/usr/bin/env node

const fs = require('fs');
const path = require('path');

/**
 * Publish the network protocol manifests synced from genlayer-node as static
 * downloads. content/validators/<network>.protocol-manifest.json is served at
 * /validators/<network>.protocol-manifest.json. The public copies are build
 * output (gitignored).
 *
 * Also the release manifest schema, served at
 * /validators/release-manifest.schema.json once a sync has brought it (the node
 * ships it from v0.6.2; before that there is nothing to publish).
 */
const MANIFESTS = ['bradbury.protocol-manifest.json', 'clarke.protocol-manifest.json'];
const OPTIONAL = ['release-manifest.schema.json'];

function publishNetworkManifests() {
  const sourceDir = path.join(process.cwd(), 'content/validators');
  const targetDir = path.join(process.cwd(), 'public/validators');
  fs.mkdirSync(targetDir, { recursive: true });

  for (const name of [...MANIFESTS, ...OPTIONAL]) {
    const source = path.join(sourceDir, name);
    if (!fs.existsSync(source) && OPTIONAL.includes(name)) {
      fs.rmSync(path.join(targetDir, name), { force: true });
      continue;
    }
    if (!fs.existsSync(source)) {
      console.error(`Manifest ${source} does not exist`);
      process.exitCode = 1;
      continue;
    }
    // Fail the build on a manifest that is not valid JSON.
    JSON.parse(fs.readFileSync(source, 'utf8'));
    fs.copyFileSync(source, path.join(targetDir, name));
    console.log(`Published ${name} to public/validators/`);
  }
}

if (require.main === module) {
  publishNetworkManifests();
}

module.exports = { publishNetworkManifests };
