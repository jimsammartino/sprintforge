---
id: STORY-004
title: Allow users to build a list of Depends On User Stories in the User Story UI
epicId: EPIC-001
sprintId: SPRINT-001
status: queued
pipelineStage: idle
priority: medium
model: repo_default
thinkingLevel: repo_default
planningStrategy: repo_default
developmentStrategy: repo_default
queueOrder: 1
labels: []
acceptanceCriteria:
  - id: AC-1
    text: The UI for editing a User Story has a Depends On User Stories list.
    met: false
  - id: AC-2
    text: The Depends On User Stories list allows users to add and remove User Stories to and from the list.
    met: false
  - id: AC-3
    text: >-
      The Depends On User Story Add UI allows users to type part of a User Story name and the UI shows suggested User
      Stories from which to choose that match that partial name or description.
    met: false
  - id: AC-4
    text: >-
      Attempting to process a User Story that has one or more Depends On User Stories defined either fails to process if
      the depended on user stories are not successfully completed and a Toast-like alert appears in the UI and remains
      until cleared.
    met: false
  - id: AC-5
    text: Retrofit the Depends On User Stories functionality into the generative features such as those added in STORY-003.
    met: false
validationCommands: []
createdAt: '2026-12-31T03:55:41.528Z'
updatedAt: '2026-12-31T04:15:57.160Z'
---

Allow users to build a list of Depends On User Stories in the User Story UI. The user can click an Add button above the list to add a User Story on which the current User Story depends. The user can click a Remove button to remove a Depends On User Story from the list. A User Story cannot be processed without its Depends On User Stories first having been successfully completed.

Add a Depended On By User Stories list that presents a read-only list of the User Stories that depend on this User Story. The name of each User Story should be clickable, allowing the user to open that User Story. Show a Save Changes dialog if any unsaved changes would be lost.

Ensure that the Depends On User Stories functionality is incorporated into the features that generate user stories (such as the functionality added in STORY-003).
