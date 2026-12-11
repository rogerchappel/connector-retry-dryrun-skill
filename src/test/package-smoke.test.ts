import test from 'node:test';
import assert from 'node:assert/strict';
import { assertPackageContract } from '../package-smoke-contract.js';

test('package smoke contract accepts required packed entry points and files', () => {
  assert.doesNotThrow(() => assertPackageContract({
    files: new Set(['dist/src/cli.js', 'dist/src/index.js', 'README.md']),
    required: ['dist/src/cli.js', 'dist/src/index.js', 'README.md'],
    forbidden: ['dist/src/test/core.test.js'],
  }));
});

test('package smoke contract reports omitted entry points and required files', () => {
  assert.throws(() => assertPackageContract({
    files: new Set(['README.md']),
    required: ['dist/src/cli.js', 'dist/src/index.js'],
    forbidden: [],
  }), /missing files:[\s\S]*dist\/src\/cli\.js[\s\S]*dist\/src\/index\.js/);
});

test('package smoke contract rejects test artifacts in the packed files', () => {
  assert.throws(() => assertPackageContract({
    files: new Set(['dist/src/cli.js', 'dist/src/test/core.test.js']),
    required: ['dist/src/cli.js'],
    forbidden: ['dist/src/test/core.test.js'],
  }), /unexpectedly packed:[\s\S]*dist\/src\/test\/core\.test\.js/);
});
