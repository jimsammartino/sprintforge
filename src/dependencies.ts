import type { Story, UnmetDependency } from './types.js';

export function normalizeDependsOn(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of input) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

export function detectDependencyCycle(
  storyId: string,
  proposedDependsOn: ReadonlyArray<string>,
  allStories: ReadonlyArray<Pick<Story, 'id' | 'dependsOn'>>
): string[] | null {
  const normalized = normalizeDependsOn(proposedDependsOn);
  if (normalized.length === 0) return null;

  const depsById = new Map<string, string[]>();
  for (const s of allStories) {
    if (s.id === storyId) continue;
    depsById.set(s.id, normalizeDependsOn(s.dependsOn));
  }

  const visited = new Set<string>();

  const dfs = (curr: string, path: string[]): string[] | null => {
    if (curr === storyId) {
      return [...path, storyId];
    }
    if (visited.has(curr)) return null;
    visited.add(curr);
    const nextPath = [...path, curr];
    const nextDeps = depsById.get(curr) ?? [];
    for (const next of nextDeps) {
      const cycle = dfs(next, nextPath);
      if (cycle) return cycle;
    }
    return null;
  };

  for (const depId of normalized) {
    const cycle = dfs(depId, [storyId]);
    if (cycle) return cycle;
  }
  return null;
}

export function wouldCreateDependencyCycle(
  storyId: string,
  candidateDepId: string,
  allStories: ReadonlyArray<Pick<Story, 'id' | 'dependsOn'>>
): boolean {
  return detectDependencyCycle(storyId, [candidateDepId], allStories) !== null;
}

export function getUnmetDependencies(
  story: Pick<Story, 'id' | 'dependsOn'>,
  allStories: ReadonlyArray<Pick<Story, 'id' | 'title' | 'status'>>
): UnmetDependency[] {
  const byId = new Map(allStories.map((s) => [s.id, s]));
  const unmet: UnmetDependency[] = [];
  for (const depId of normalizeDependsOn(story.dependsOn)) {
    const dep = byId.get(depId);
    if (!dep) {
      unmet.push({ id: depId, status: 'missing' });
    } else if (dep.status !== 'done') {
      unmet.push({ id: dep.id, title: dep.title, status: dep.status });
    }
  }
  return unmet;
}

export function canProcessStory(
  story: Pick<Story, 'id' | 'dependsOn'>,
  allStories: ReadonlyArray<Pick<Story, 'id' | 'title' | 'status'>>
): { ok: boolean; unmet: UnmetDependency[] } {
  const unmet = getUnmetDependencies(story, allStories);
  return { ok: unmet.length === 0, unmet };
}

export function formatUnmetDependencyItem(dep: UnmetDependency): string {
  const statusLabel = dep.status.replace(/_/g, ' ');
  return dep.title ? `${dep.id}: ${dep.title} (${statusLabel})` : `${dep.id} (${statusLabel})`;
}

export function formatUnmetDependenciesMessage(
  story: Pick<Story, 'id' | 'title'>,
  unmet: ReadonlyArray<UnmetDependency>
): string {
  return `Cannot process ${story.id} ("${story.title}"): depends on incomplete user stor${
    unmet.length === 1 ? 'y' : 'ies'
  }: ${unmet.map(formatUnmetDependencyItem).join('; ')}. Complete all Depends On user stories first.`;
}

export function getDependedOnByStories<T extends Pick<Story, 'id' | 'dependsOn'>>(
  storyId: string,
  allStories: ReadonlyArray<T>
): T[] {
  return allStories.filter(
    (s) => s.id !== storyId && Array.isArray(s.dependsOn) && s.dependsOn.includes(storyId)
  );
}

export function filterDependencyCandidates<
  T extends Pick<Story, 'id' | 'title' | 'description' | 'status' | 'dependsOn'>,
>(opts: {
  currentStoryId?: string;
  currentDependsOn: ReadonlyArray<string>;
  allStories: ReadonlyArray<T>;
  query: string;
}): T[] {
  const currentSet = new Set(normalizeDependsOn(opts.currentDependsOn));
  const eligible = opts.allStories.filter((s) => {
    if (opts.currentStoryId && s.id === opts.currentStoryId) return false;
    if (currentSet.has(s.id)) return false;
    if (opts.currentStoryId && wouldCreateDependencyCycle(opts.currentStoryId, s.id, opts.allStories)) {
      return false;
    }
    return true;
  });

  const q = opts.query.trim().toLowerCase();
  if (!q) {
    return eligible.sort((a, b) => a.id.localeCompare(b.id));
  }

  const scored: Array<{ story: T; rank: number }> = [];
  for (const s of eligible) {
    const idMatch = s.id.toLowerCase().includes(q);
    const titleMatch = s.title.toLowerCase().includes(q);
    const descMatch = (s.description ?? '').toLowerCase().includes(q);
    if (!idMatch && !titleMatch && !descMatch) continue;
    const rank = idMatch || titleMatch ? 0 : 1;
    scored.push({ story: s, rank });
  }

  scored.sort((a, b) => a.rank - b.rank || a.story.id.localeCompare(b.story.id));
  return scored.map((item) => item.story);
}
