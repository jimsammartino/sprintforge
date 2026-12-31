import React, { useEffect, useMemo, useRef, useState } from 'react';
import { filterDependencyCandidates } from '../../../src/dependencies';
import type { Story } from '../../../src/types';

export interface DependsOnSectionProps {
  currentStoryId?: string;
  dependsOn: string[];
  allStories: Story[];
  disabled?: boolean;
  onAdd: (storyId: string) => void;
  onRemove: (storyId: string) => void;
  onOpenStory?: (storyId: string) => void;
}

export const DependsOnSection: React.FC<DependsOnSectionProps> = ({
  currentStoryId,
  dependsOn,
  allStories,
  disabled = false,
  onAdd,
  onRemove,
  onOpenStory,
}) => {
  const [addOpen, setAddOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const suggestions = useMemo(
    () =>
      filterDependencyCandidates({
        currentStoryId,
        currentDependsOn: dependsOn,
        allStories,
        query,
      }),
    [currentStoryId, dependsOn, allStories, query]
  );

  useEffect(() => {
    if (!addOpen) return;
    inputRef.current?.focus();
    const handleOutsideClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setAddOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
    };
  }, [addOpen]);

  const handleSelectCandidate = (storyId: string) => {
    onAdd(storyId);
    setQuery('');
    setAddOpen(false);
  };

  return (
    <div className="sf-field" ref={containerRef}>
      <div className="sf-card-top" style={{ marginBottom: 4 }}>
        <label className="sf-label" style={{ margin: 0 }}>
          Depends On User Stories ({dependsOn.length})
        </label>
        <button
          type="button"
          className="sf-btn sm"
          disabled={disabled}
          onClick={() => {
            setAddOpen((open) => {
              if (open) setQuery('');
              return !open;
            });
          }}
        >
          + Add
        </button>
      </div>

      {addOpen && (
        <div className="sf-dep-picker">
          <input
            ref={inputRef}
            className="sf-input"
            value={query}
            disabled={disabled}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                setAddOpen(false);
                setQuery('');
              } else if (e.key === 'Enter') {
                e.preventDefault();
                if (suggestions.length > 0) {
                  handleSelectCandidate(suggestions[0].id);
                }
              }
            }}
            placeholder="Type part of a User Story name, description, or ID..."
          />
          <div className="sf-dep-suggestions" role="listbox" aria-label="Suggested User Stories">
            {suggestions.length === 0 ? (
              <div className="sf-muted" style={{ fontSize: 11.5, padding: '6px 8px' }}>
                {query.trim()
                  ? 'No matching User Stories found.'
                  : 'No eligible User Stories available to add.'}
              </div>
            ) : (
              suggestions.map((candidate) => (
                <button
                  key={candidate.id}
                  type="button"
                  role="option"
                  className="sf-dep-suggestion"
                  disabled={disabled}
                  onClick={() => handleSelectCandidate(candidate.id)}
                >
                  <div className="sf-dep-suggestion-top">
                    <span className="sf-id">{candidate.id}</span>
                    <strong className="sf-dep-suggestion-title">{candidate.title}</strong>
                    <span className={`sf-pill ${candidate.status === 'done' ? 'success' : ''}`}>
                      {candidate.status.replace(/_/g, ' ')}
                    </span>
                  </div>
                  {candidate.description && (
                    <div className="sf-dep-suggestion-desc">{candidate.description}</div>
                  )}
                </button>
              ))
            )}
          </div>
        </div>
      )}

      {dependsOn.length === 0 ? (
        <div
          className="sf-muted"
          style={{
            fontSize: 11.5,
            padding: '6px 8px',
            border: '1px dashed var(--sf-border-2)',
            borderRadius: 6,
          }}
        >
          No Depends On User Stories defined. Click &ldquo;+ Add&rdquo; above to require prerequisite User Stories.
        </div>
      ) : (
        dependsOn.map((depId) => {
          const depStory = allStories.find((s) => s.id === depId);
          return (
            <div key={depId} className="sf-dep-row">
              <div className="sf-dep-row-info">
                <span className="sf-id">{depId}</span>
                {depStory ? (
                  onOpenStory ? (
                    <button
                      type="button"
                      className="sf-link"
                      title={depStory.title}
                      onClick={() => onOpenStory(depId)}
                    >
                      {depStory.title}
                    </button>
                  ) : (
                    <span className="sf-dep-title" title={depStory.title}>
                      {depStory.title}
                    </span>
                  )
                ) : (
                  <span className="sf-muted">(Missing story)</span>
                )}
                {!depStory ? (
                  <span className="sf-pill danger">missing</span>
                ) : depStory.status === 'done' ? (
                  <span className="sf-pill success">✓ done</span>
                ) : (
                  <span className="sf-pill warning">{depStory.status.replace(/_/g, ' ')}</span>
                )}
              </div>
              <button
                type="button"
                className="sf-btn danger sm"
                disabled={disabled}
                onClick={() => onRemove(depId)}
              >
                Remove
              </button>
            </div>
          );
        })
      )}
    </div>
  );
};
