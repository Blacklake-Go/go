const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const { after, test } = require('node:test');
const { JSDOM } = require('jsdom');
const ts = require('typescript');

// No resources option: the DOM never fetches remote account pictures. Tests
// deliver native error events to actual React-rendered image elements.
const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'https://go.example.test',
});
global.window = dom.window;
global.document = dom.window.document;
global.HTMLElement = dom.window.HTMLElement;
global.MutationObserver = dom.window.MutationObserver;
global.ResizeObserver = class {
  observe() {}
  disconnect() {}
};
global.IS_REACT_ACT_ENVIRONMENT = true;

const React = require('react');
const { act } = React;
const { createRoot } = require('react-dom/client');
const root = path.resolve(__dirname, '../..');
const integration = {
  id: 'synthetic-channel',
  identifier: 'tiktok',
  name: 'Example channel',
  picture: '/uploads/missing-channel.jpg',
};
const store = {
  selectedIntegrations: [{ integration }],
  current: integration.id,
  locked: false,
  setCurrent() {},
  setHide() {},
  addOrRemoveSelectedIntegration() {},
};
const aliases = {
  '@gitroom/frontend/': 'apps/frontend/src/',
  '@gitroom/react/': 'libraries/react-shared-libraries/src/',
};
const loaded = new Map();

// Load the real components; only the composer's unrelated account/context and
// modal hooks are replaced. Neither image component nor its handlers is mocked.
function loadSource(filename) {
  if (loaded.has(filename)) return loaded.get(filename).exports;
  const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    fileName: filename,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  }).outputText;
  const module = { exports: {} };
  loaded.set(filename, module);
  const localRequire = (id) => {
    if (id === '@gitroom/frontend/components/new-launch/store') {
      return { useLaunchStore: (select) => select(store) };
    }
    if (id === 'zustand/react/shallow') {
      return { useShallow: (select) => select };
    }
    if (
      id === '@gitroom/frontend/components/launches/helpers/use.existing.data'
    ) {
      return { useExistingData: () => ({ integration: integration.id }) };
    }
    if (id === '@gitroom/frontend/components/layout/new-modal') {
      return { useDecisionModal: () => ({ open: async () => false }) };
    }
    if (id === '@gitroom/react/translation/get.transation.service.client') {
      return { useT: () => (_key, fallback) => fallback };
    }
    if (id === '@gitroom/frontend/components/ui/icons') {
      return { GlobalIcon: () => null };
    }
    const alias = Object.keys(aliases).find((prefix) => id.startsWith(prefix));
    const sourcePath = alias
      ? path.join(root, aliases[alias], id.slice(alias.length))
      : id.startsWith('.')
      ? path.resolve(path.dirname(filename), id)
      : undefined;
    if (sourcePath) {
      const source = ['.tsx', '.ts']
        .map((ext) => sourcePath + ext)
        .find(fs.existsSync);
      if (!source) throw new Error(`Cannot resolve component: ${id}`);
      return loadSource(source);
    }
    return createRequire(filename)(id);
  };
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`, {
    filename,
  })(localRequire, module, module.exports);
  return module.exports;
}

const ImageWithFallback = loadSource(
  path.join(
    root,
    'libraries/react-shared-libraries/src/helpers/image.with.fallback.tsx'
  )
).default;
const { SelectCurrent } = loadSource(
  path.join(root, 'apps/frontend/src/components/new-launch/select.current.tsx')
);

async function withRoot(run) {
  const container = document.createElement('div');
  document.body.append(container);
  const reactRoot = createRoot(container);
  try {
    await run(container, async (element) => {
      await act(async () => reactRoot.render(element));
    });
  } finally {
    await act(async () => reactRoot.unmount());
    container.remove();
  }
}

async function imageError(image) {
  await act(async () => image.dispatchEvent(new dom.window.Event('error')));
}

const avatar = (src) =>
  React.createElement(ImageWithFallback, {
    src,
    fallbackSrc: '/no-picture.jpg',
    width: 42,
    height: 42,
    alt: 'Example channel',
    className: 'rounded-full',
  });

test('a failed account image switches to the fallback through a real DOM error event', async () => {
  await withRoot(async (container, render) => {
    await render(avatar('/uploads/missing-avatar.jpg'));
    const image = container.querySelector('img');
    assert.equal(image.getAttribute('src'), '/uploads/missing-avatar.jpg');
    await imageError(image);
    assert.equal(image.getAttribute('src'), '/no-picture.jpg');
    assert.equal(image.getAttribute('width'), '42');
    assert.equal(image.getAttribute('height'), '42');
    assert.equal(image.className, 'rounded-full');
    assert.equal(image.alt, 'Example channel');
  });
});

test('a changed account image is retried after the previous image failed', async () => {
  await withRoot(async (container, render) => {
    await render(avatar('/uploads/old-avatar.jpg'));
    const image = container.querySelector('img');
    await imageError(image);
    assert.equal(image.getAttribute('src'), '/no-picture.jpg');
    await render(avatar('/uploads/new-avatar.jpg'));
    assert.equal(image.getAttribute('src'), '/uploads/new-avatar.jpg');
    await imageError(image);
    assert.equal(image.getAttribute('src'), '/no-picture.jpg');
  });
});

test('the selected-channel tab executes its existing direct error handler', async () => {
  await withRoot(async (container, render) => {
    await render(React.createElement(SelectCurrent));
    const image = container.querySelector(`img[src="${integration.picture}"]`);
    assert.ok(image, 'the actual selected-channel avatar is rendered');
    await imageError(image);
    assert.equal(image.getAttribute('src'), '/no-picture.jpg');
    assert.equal(image.getAttribute('srcset'), '/no-picture.jpg');
    assert.equal(image.getAttribute('width'), '26');
  });
});

after(() => dom.window.close());
