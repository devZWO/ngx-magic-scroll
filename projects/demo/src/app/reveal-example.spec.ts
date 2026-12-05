import type { MagicScrollRestorationStatus } from '@devzwo/ngx-magic-scroll';
import {
  parseRevealJourney,
  describeRevealReturnResult,
  captureFirstReturnRestorationRevision,
  isElementInViewport,
  reconcileMissingProjectAttempt,
  type MissingProjectAttempt,
  type RevealCorrectionMeasurement,
} from './reveal-example';

function pendingStatus(revision: number, destination = 'projekt-99'): MagicScrollRestorationStatus {
  return { state: 'pending', revision, destination };
}

describe('RevealExample route and missing-project attempt state', () => {
  it('uses the overview for an absent or unknown journey and preserves known journeys', () => {
    expect(parseRevealJourney(null)).toBe('overview');
    expect(parseRevealJourney('unknown')).toBe('overview');
    expect(parseRevealJourney('missing')).toBe('missing');
    expect(parseRevealJourney('return')).toBe('return');
  });

  it('captures a matching pending project attempt and keeps it consumed for that revision', () => {
    const currentAttempt: MissingProjectAttempt = {
      destination: 'projekt-99',
      revision: 3,
      consumed: false,
    };
    const captured = reconcileMissingProjectAttempt('missing', pendingStatus(3), null);
    expect(captured).toEqual(currentAttempt);

    const consumedAttempt = { ...currentAttempt, consumed: true };
    expect(reconcileMissingProjectAttempt('missing', pendingStatus(3), consumedAttempt)).toBe(
      consumedAttempt,
    );
  });

  it('starts a new attempt when the same fragment has a newer restoration revision', () => {
    const consumedAttempt: MissingProjectAttempt = {
      destination: 'projekt-99',
      revision: 3,
      consumed: true,
    };

    expect(reconcileMissingProjectAttempt('missing', pendingStatus(4), consumedAttempt)).toEqual({
      destination: 'projekt-99',
      revision: 4,
      consumed: false,
    });
  });

  it('discards canceled or mismatched restoration attempts', () => {
    const currentAttempt: MissingProjectAttempt = {
      destination: 'projekt-99',
      revision: 3,
      consumed: false,
    };

    expect(
      reconcileMissingProjectAttempt(
        'missing',
        { state: 'cancelled', revision: 3, destination: 'projekt-99', reason: 'user-interaction' },
        currentAttempt,
      ),
    ).toBeNull();
    expect(
      reconcileMissingProjectAttempt('missing', pendingStatus(3, 'skills'), currentAttempt),
    ).toBe(null);
    expect(reconcileMissingProjectAttempt('missing', null, currentAttempt)).toBeNull();
  });

  it('clears a project attempt when the visitor leaves its scenario', () => {
    const currentAttempt: MissingProjectAttempt = {
      destination: 'projekt-99',
      revision: 3,
      consumed: false,
    };

    expect(reconcileMissingProjectAttempt('overview', pendingStatus(3), currentAttempt)).toBeNull();
    expect(reconcileMissingProjectAttempt('return', pendingStatus(3), currentAttempt)).toBeNull();
  });

  it('captures only the first matching return restoration revision', () => {
    const attempt = {
      destination: 'skills',
      revision: 3,
      historyEntryToken: 'skills-3',
    };
    const captured = captureFirstReturnRestorationRevision(attempt, 4);

    expect(captured).toEqual({ ...attempt, restorationRevision: 4 });
    expect(
      captureFirstReturnRestorationRevision({ ...attempt, restorationRevision: 4 }, 4),
    ).toEqual({ ...attempt, restorationRevision: 4 });
    expect(
      captureFirstReturnRestorationRevision({ ...attempt, restorationRevision: 4 }, 5),
    ).toBeNull();
    expect(captureFirstReturnRestorationRevision(attempt, 3)).toBe(attempt);
  });

  it('counts any visible intersection as in-view, including oversized sections', () => {
    const target = document.createElement('section');
    target.getClientRects = () => ({ length: 1 }) as DOMRectList;
    const view = { innerWidth: 800, innerHeight: 600 };
    target.getBoundingClientRect = () =>
      ({ top: 100, bottom: 900, left: 0, right: 800, width: 800, height: 800 }) as DOMRect;

    expect(isElementInViewport(target, view)).toBe(true);

    const outOfViewBounds = [
      { top: 100, bottom: 900, left: 0, right: 800, width: 0, height: 800 },
      { top: 100, bottom: 900, left: 0, right: 800, width: 800, height: 0 },
      { top: -900, bottom: 0, left: 0, right: 800, width: 800, height: 900 },
      { top: 100, bottom: 900, left: -800, right: 0, width: 800, height: 800 },
      { top: 600, bottom: 900, left: 0, right: 800, width: 800, height: 300 },
      { top: 100, bottom: 900, left: 800, right: 900, width: 100, height: 800 },
    ];
    for (const bounds of outOfViewBounds) {
      target.getBoundingClientRect = () => bounds as DOMRect;
      expect(isElementInViewport(target, view)).toBe(false);
    }

    expect(isElementInViewport(target, null)).toBe(false);
    target.getClientRects = () => ({ length: 0 }) as DOMRectList;
    expect(isElementInViewport(target, view)).toBe(false);
  });

  it('only reports an unchanged list when the focused button was already visible', () => {
    const measurement: RevealCorrectionMeasurement = {
      focused: true,
      wasVisible: true,
      visibleAfter: true,
      regionMoved: false,
      documentMoved: false,
      revealStarted: false,
    };

    expect(describeRevealReturnResult(measurement)).toBe(
      'The Skills button regained focus, and the list stayed still because it was already visible.',
    );
  });

  it('only reports a correction when the hidden button is revealed by local movement', () => {
    const measurement: RevealCorrectionMeasurement = {
      focused: true,
      wasVisible: false,
      visibleAfter: true,
      regionMoved: true,
      documentMoved: false,
      revealStarted: true,
    };

    expect(describeRevealReturnResult(measurement)).toBe(
      'The Skills button regained focus and the list moved to reveal it below the header.',
    );
  });

  it('does not claim a focus or visibility result that was not observed', () => {
    const notFocused: RevealCorrectionMeasurement = {
      focused: false,
      wasVisible: false,
      visibleAfter: false,
      regionMoved: false,
      documentMoved: false,
      revealStarted: false,
    };
    const unexpectedMovement: RevealCorrectionMeasurement = {
      focused: true,
      wasVisible: false,
      visibleAfter: true,
      regionMoved: true,
      documentMoved: true,
      revealStarted: true,
    };

    expect(describeRevealReturnResult(notFocused)).toBe(
      'The Skills button could not receive focus after returning.',
    );
    expect(describeRevealReturnResult(unexpectedMovement)).toBe(
      'The Skills button regained focus, but the list could not confirm that it was fully visible.',
    );
  });
});
