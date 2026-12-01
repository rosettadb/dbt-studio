import { BrowserWindow } from 'electron';
import { createMainWindow } from '../../../../src/main/windows/main';

jest.mock('../../../../src/main/utils/windowState', () => ({
  createWindowStateKeeper: () => ({
    getInitialBounds: () => ({
      width: 1200,
      height: 800,
      x: 0,
      y: 0,
      isMaximized: false,
    }),
    track: jest.fn(),
  }),
}));
jest.mock('../../../../src/main/utils/setupHelpers', () => ({
  resolveHtmlPath: () => 'http://localhost:1212/index.html',
}));
jest.mock('../../../../src/main/windows/main/menu', () =>
  jest.fn().mockImplementation(() => ({ buildMenu: jest.fn() })),
);
// Only the zoom helpers are used; this keeps the board server's imports out
jest.mock('../../../../src/main/utils/dbtChartsServer', () => ({
  getRunningServerOrigin: jest.fn(),
}));

// A window whose zoom level is a plain number, and which keeps the handlers
// the app registers on its page
const createFakeWindow = () => {
  let zoomLevel = 0;
  const pageHandlers: Record<string, (...args: any[]) => void> = {};
  return {
    pageHandlers,
    on: jest.fn(),
    loadURL: jest.fn(),
    webContents: {
      on: jest.fn((eventName: string, handler: (...args: any[]) => void) => {
        pageHandlers[eventName] = handler;
      }),
      setWindowOpenHandler: jest.fn(),
      getZoomLevel: () => zoomLevel,
      setZoomLevel: jest.fn((nextZoomLevel: number) => {
        zoomLevel = nextZoomLevel;
      }),
    },
  };
};

const pressKey = (
  fakeWindow: ReturnType<typeof createFakeWindow>,
  key: string,
  modifiers: Partial<{ control: boolean; meta: boolean }> = {},
) => {
  const event = { preventDefault: jest.fn() };
  fakeWindow.pageHandlers['before-input-event'](event, {
    type: 'keyDown',
    key,
    control: false,
    meta: false,
    alt: false,
    ...modifiers,
  });
  return event;
};

describe('main window zoom shortcuts', () => {
  const originalPlatform = process.platform;
  let fakeWindow: ReturnType<typeof createFakeWindow>;

  const openWindowOn = (platform: string) => {
    Object.defineProperty(process, 'platform', { value: platform });
    fakeWindow = createFakeWindow();
    (BrowserWindow as unknown as jest.Mock).mockImplementation(
      () => fakeWindow,
    );
    createMainWindow(jest.fn());
  };

  afterEach(() => {
    Object.defineProperty(process, 'platform', { value: originalPlatform });
  });

  it.each(['win32', 'linux'])(
    'zooms in, out and back to Actual Size with Ctrl +/-/0 on %s, which has no menu',
    (platform) => {
      openWindowOn(platform);

      const zoomInEvent = pressKey(fakeWindow, '=', { control: true });
      expect(zoomInEvent.preventDefault).toHaveBeenCalled();
      expect(fakeWindow.webContents.getZoomLevel()).toBe(0.5);

      pressKey(fakeWindow, '+', { control: true });
      expect(fakeWindow.webContents.getZoomLevel()).toBe(1);

      pressKey(fakeWindow, '-', { control: true });
      pressKey(fakeWindow, '-', { control: true });
      pressKey(fakeWindow, '-', { control: true });
      expect(fakeWindow.webContents.getZoomLevel()).toBe(-0.5);

      pressKey(fakeWindow, '0', { control: true });
      expect(fakeWindow.webContents.getZoomLevel()).toBe(0);
    },
  );

  it('lets other key presses through to the page', () => {
    openWindowOn('win32');

    const event = pressKey(fakeWindow, 's', { control: true });

    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(fakeWindow.webContents.setZoomLevel).not.toHaveBeenCalled();
  });

  it("leaves zoom to the View menu on macOS, so Cmd +/- don't zoom twice", () => {
    openWindowOn('darwin');

    expect(fakeWindow.pageHandlers['before-input-event']).toBeUndefined();
  });
});
