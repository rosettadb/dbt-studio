import {
  receiveNewProjectLink,
  takeNewProjectLink,
} from '../../../../src/main/utils/newProjectLink';

describe('links that start a new project', () => {
  beforeEach(() => takeNewProjectLink());

  it.each([
    'rosetta://hub/phihung-titanic',
    // Windows and browsers may add the slash.
    'rosetta://hub/phihung-titanic/',
  ])('keeps %s until it is taken, once', (url) => {
    expect(receiveNewProjectLink(url)).toBe(true);
    expect(takeNewProjectLink()).toEqual({
      sourceId: 'hub',
      itemId: 'phihung-titanic',
    });
    expect(takeNewProjectLink()).toBeNull();
  });

  it('keeps only the last of several links', () => {
    receiveNewProjectLink('rosetta://hub/first');
    receiveNewProjectLink('rosetta://hub/second');
    expect(takeNewProjectLink()).toEqual({ sourceId: 'hub', itemId: 'second' });
  });

  it.each([
    'rosetta://',
    'rosetta:///',
    'rosetta://hub',
    'rosetta://auth?token=abc',
    'rosetta://auth/?token=abc',
    'rosetta://hub/../secrets',
    'rosetta://hub/titanic/files',
    'rosetta://hub/titanic?path=C:/',
    'rosetta://hub/Titanic%20Data',
    `rosetta://hub/${'a'.repeat(65)}`,
    'https://hub/titanic',
  ])('leaves %s alone', (url) => {
    expect(receiveNewProjectLink(url)).toBe(false);
    expect(takeNewProjectLink()).toBeNull();
  });
});
