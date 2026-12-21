@UC-ANTIGRAVITY-2
@world:security
Feature: A module's edit guard holds a conversation's edits
  A module on the kehikko may refuse edits in a main checkout. The module's hook asks before every edit Antigravity
  makes (write_to_file, replace_file_content, multi_replace_file_content), and refuses one in the project's main
  checkout with that module's words; edits in a worktree, or outside any checkout, go through.

  Background:
    Given the project is a git repository with a worktree "fix-login"
    And a module on the kehikko refuses edits in a main checkout: "Work in a worktree: git worktree add"
    And the module started "Fix the login" in "Auth"

  Scenario: An edit in the project's main checkout is refused with the module's words
    When "Fix the login" uses replace_file_content on "src/a.ts" in the main checkout
    Then the edit is refused: "Work in a worktree: git worktree add"
    When "Fix the login" uses write_to_file on "src/a.ts" by a path relative to the main checkout
    Then the edit is refused: "Work in a worktree: git worktree add"
    When "Fix the login" uses multi_replace_file_content on "notes.md" in the main checkout
    Then the edit is refused: "Work in a worktree: git worktree add"

  Scenario: Edits in a worktree, or outside any checkout, go through
    When "Fix the login" uses replace_file_content on "src/a.ts" in the worktree "fix-login"
    Then the edit goes through
    When "Fix the login" uses write_to_file on "note.md" outside any checkout
    Then the edit goes through
