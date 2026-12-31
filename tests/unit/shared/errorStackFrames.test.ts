import { getErrorStackFrames } from '../../../src/shared/errorStackFrames';

const LIKE_A_STACK = 'bad\n    at f (/work/src/renderer/payroll.ts:1:2)';

class OwnError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OwnError';
  }
}

const changedTo = (message: string) => {
  const error = new Error(LIKE_A_STACK);
  // Read before the change, so the stack keeps the first message.
  expect(error.stack).toContain('payroll');
  error.message = message;
  return error;
};

describe('getErrorStackFrames', () => {
  it.each([
    ['one line', new Error('payroll')],
    ['several lines', new Error('a\npayroll\nb')],
    ['a message like a stack', new Error(LIKE_A_STACK)],
    ['no message', new Error()],
    ['a letter that is in the name too', new Error('r')],
    ['an own class', new OwnError('payroll')],
  ])('keeps only where it happened: %s', (_name, error) => {
    const frames = getErrorStackFrames(error);
    expect(frames).toMatch(/^(\n +at .+)+$/);
    expect(frames).not.toContain('payroll');
    // The main process does it again with what the window sent.
    expect(getErrorStackFrames({ stack: frames })).toBe(frames);
  });

  it.each([
    ['the message was wrapped', changedTo(`Failed: ${LIKE_A_STACK}`)],
    ['the message was replaced', changedTo('other')],
    ['the message was emptied', changedTo('')],
    ['the stack is no text', { message: 'x', stack: 5 }],
    ['there is no stack', { message: 'x' }],
  ])('leaves it out when %s', (_name, error) => {
    expect(getErrorStackFrames(error)).toBeUndefined();
  });
});
