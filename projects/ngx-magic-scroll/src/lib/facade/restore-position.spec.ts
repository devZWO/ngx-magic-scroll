import { TestBed } from '@angular/core/testing';
import { Injector } from '@angular/core';
import type { ElementAlignment } from '../navigation/scroll-service';
import { createRestorePositionTask } from './restore-position';

function fixture() {
  const host = document.createElement('div');
  host.setAttribute('magicScroll', '');
  const target = document.createElement('section');
  host.append(target);
  document.body.append(host);
  onTestFinished(() => host.remove());
  vi.spyOn(target, 'getClientRects').mockReturnValue([new DOMRect()] as unknown as DOMRectList);
  const controller = new AbortController();
  const frames: FrameRequestCallback[] = [];
  const schedule = vi
    .spyOn(window, 'requestAnimationFrame')
    .mockImplementation((cb) => frames.push(cb));
  const cancelFrame = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined);
  const isCurrent = vi.fn(() => true);
  const move = vi.fn((port: HTMLElement, top: number) => (port.scrollTop = top));
  const finish = vi.fn();
  const measure = vi.fn((): ElementAlignment => ({
    scrollable: host,
    top: 150,
    displacement: 150 - host.scrollTop,
    clamped: false,
  }));
  const task = createRestorePositionTask({
    document,
    host,
    view: window,
    injector: TestBed.inject(Injector),
    signal: controller.signal,
    isCurrent,
    findTarget: () => target,
    measure,
    move,
    finish,
    smooth: true,
  });
  const start = async () => {
    task.start();
    await Promise.resolve();
  };
  const frame = (time: number) => frames.shift()!(time);
  return {
    task,
    controller,
    start,
    frame,
    isCurrent,
    move,
    finish,
    measure,
    host,
    target,
    schedule,
    cancelFrame,
  };
}

afterEach(() => vi.restoreAllMocks());

it('checks identity even when an obsolete frame is delivered', async () => {
  const { task, isCurrent, start, frame, move, finish } = fixture();
  await start();
  isCurrent.mockReturnValue(false);
  frame(0);
  await expect(task.promise).resolves.toEqual({ status: 'cancelled' });
  expect(move).not.toHaveBeenCalled();
  expect(finish).toHaveBeenCalledOnce();
});

it('does not schedule a frame when aborted at the readiness handoff', async () => {
  const { task, controller, schedule, finish } = fixture();
  task.start();
  controller.abort();
  await expect(task.promise).resolves.toEqual({ status: 'cancelled' });
  expect(schedule).not.toHaveBeenCalled();
  expect(finish).toHaveBeenCalledOnce();
});

it.each(['port', 'geometry', 'visibility'] as const)(
  'rejects changed %s without further movement',
  async (changed) => {
    const { task, start, frame, move, measure, host, target } = fixture();
    await start();
    frame(0);
    if (changed === 'visibility') target.style.visibility = 'hidden';
    else
      measure.mockReturnValue({
        scrollable: changed === 'port' ? target : host,
        top: Infinity,
        displacement: 0,
        clamped: false,
      });
    frame(50);
    await expect(task.promise).resolves.toEqual({ status: 'unavailable' });
    expect(move).toHaveBeenCalledTimes(1);
  },
);

it('stabilizes after the animation and incorporates a final layout change', async () => {
  const { task, start, frame, host, measure, finish } = fixture();
  await start();
  frame(0);
  frame(90);
  expect(host.scrollTop).toBeGreaterThan(0);
  expect(host.scrollTop).toBeLessThan(150);
  frame(180);
  frame(200);
  expect(finish).not.toHaveBeenCalled();
  measure.mockImplementation(() => ({
    scrollable: host,
    top: 175,
    displacement: 175 - host.scrollTop,
    clamped: false,
  }));
  task.layoutChanged();
  frame(220);
  frame(240);
  frame(260);
  await expect(task.promise).resolves.toEqual({ status: 'completed' });
  expect(host.scrollTop).toBe(175);
});
