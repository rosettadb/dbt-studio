import '@testing-library/jest-dom';
import 'openai/shims/node';
import { TextDecoder, TextEncoder } from 'util';
import { installIpcRendererMock } from './ipcRenderer.mock';

installIpcRendererMock();

if (!(global as any).TextEncoder) {
  (global as any).TextEncoder = TextEncoder;
}

if (!(global as any).TextDecoder) {
  (global as any).TextDecoder = TextDecoder;
}

// Add TransformStream polyfill for AI SDK v6
if (!(global as any).TransformStream) {
  const { TransformStream } = require('stream/web');
  (global as any).TransformStream = TransformStream;
}

// jsdom (v20 here) doesn't have structuredClone (added in jsdom v21).
// Production runs in the Electron main process (plain Node), where the
// real global is always present.
if (!(global as any).structuredClone) {
  // eslint-disable-next-line global-require
  const v8 = require('v8');
  (global as any).structuredClone = (value: unknown) =>
    v8.deserialize(v8.serialize(value));
}

// jsdom has no ResizeObserver; Electron does. A test that needs sizes
// replaces this with its own.
if (!(global as any).ResizeObserver) {
  (global as any).ResizeObserver = function ResizeObserverStub() {
    return { observe: jest.fn(), unobserve: jest.fn(), disconnect: jest.fn() };
  };
}

(global as any).fetch = jest.fn();
process.env.NODE_ENV = 'test';

// dbt projects are a project type of the dbt extension, which ships with
// Studio and is always on. Tests of Studio's own screens and services see
// it the way the running app does. Each test file gets its own registry.
// A test that starts the dbt extension itself first takes this one out with
// `global.removeDbtProjectType()`, since the extension adds it.
// eslint-disable-next-line import/first, import/order
import { registerProjectType } from '../../../src/shared/projectTypes';
// eslint-disable-next-line import/first, import/order
import { dbtProjectType } from '../../../src/extensions/dbt/shared/dbtProjectType';

(global as any).removeDbtProjectType = registerProjectType(dbtProjectType);
