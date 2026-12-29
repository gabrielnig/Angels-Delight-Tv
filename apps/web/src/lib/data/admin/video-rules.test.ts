import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { adminStatusOf, canPublish, publishChecklist, videoStub } from './video-rules';

// Off as shipped (D-452). The caption tests switch it on, so the parked feature stays tested.
const feature = vi.hoisted(() => ({ captions: false }));
vi.mock('@ad/shared/features', () => ({
  get CAPTIONS_FEATURE() {
    return feature.captions;
  },
}));

const base = videoStub({
  id: 'v1',
  title: 'Why the Sky Is Blue',
  description: 'A short look at light and the sky.',
  status: 'ready',
  captionState: 'approved',
  posterId: 'p1',
  suitability: 'everyone',
});

describe('adminStatusOf', () => {
  it('maps pipeline and publish state to the eight admin statuses', () => {
    expect(adminStatusOf({ ...base, publishState: 'published' })).toBe('published');
    expect(adminStatusOf({ ...base, publishState: 'scheduled' })).toBe('scheduled');
    expect(adminStatusOf(base)).toBe('ready');
    expect(adminStatusOf({ ...base, publishState: 'unpublished' })).toBe('ready');
    expect(adminStatusOf({ ...base, captionState: 'needs_review' })).toBe('ready');
    expect(adminStatusOf({ ...base, captionState: 'none', description: '' })).toBe('ready');
    expect(adminStatusOf({ ...base, status: 'uploading' })).toBe('uploading');
    for (const status of ['uploaded', 'validating', 'encoding'] as const) {
      expect(adminStatusOf({ ...base, status })).toBe('processing');
    }
    expect(adminStatusOf({ ...base, status: 'failed' })).toBe('failed');
  });

  it('shows draft for a new video with no details yet', () => {
    expect(adminStatusOf({ ...base, title: '', status: 'ready', captionState: 'none' })).toBe(
      'draft',
    );
  });

  it('failure wins over publish state', () => {
    expect(adminStatusOf({ ...base, status: 'failed', publishState: 'published' })).toBe('failed');
  });
});

describe('publishChecklist and canPublish (D-453)', () => {
  const bare = {
    ...base,
    description: '',
    posterId: null,
    captionState: 'none' as const,
    suitability: null,
    maturityRank: null,
  };

  it('needs only the file, prepared, and a title', () => {
    expect(publishChecklist(bare).map((i) => i.key)).toEqual(['uploaded', 'encoded', 'details']);
    expect(canPublish(bare)).toEqual({ ok: true, blockers: [] });
  });

  it('asks for a title when there is none', () => {
    const result = canPublish({ ...bare, title: '  ' });
    expect(result.blockers.map((b) => b.detail)).toEqual(['Add a title.']);
  });

  it('lets a video that is still being prepared through, and stops one that failed', () => {
    for (const status of ['uploading', 'uploaded', 'validating', 'encoding'] as const)
      expect(canPublish({ ...bare, status }).ok).toBe(true);
    expect(canPublish({ ...bare, status: 'failed' }).blockers.map((b) => b.key)).toEqual([
      'encoded',
    ]);
  });
});

describe('with the captions feature on (parked, D-452)', () => {
  beforeAll(() => {
    feature.captions = true;
  });
  afterAll(() => {
    feature.captions = false;
  });

  it('badges and blocks until captions are approved', () => {
    const video = { ...base, captionState: 'needs_review' as const };
    expect(adminStatusOf(video)).toBe('needs_captions');
    const result = canPublish(video, { requireApprovedCaptions: true });
    expect(result.blockers.map((b) => b.detail)).toEqual([
      'Captions need review before this can go live.',
    ]);
  });

  it('can relax the captions rule from settings or with a reason', () => {
    const video = { ...base, captionState: 'none' as const };
    expect(canPublish(video, { requireApprovedCaptions: false }).ok).toBe(true);
    expect(canPublish({ ...video, captionOverrideReason: 'Music only' }).ok).toBe(true);
  });
});
