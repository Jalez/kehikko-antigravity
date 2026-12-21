@world:program
Feature: Work with Antigravity

  @UC-ANTIGRAVITY-6
  Scenario: Start and resume the selected conversation
    Given a new Antigravity conversation
    When I start Auth
    Then the initial launch uses the Antigravity start arguments
    When I reopen the recorded conversation
    Then the launch selects its exact session

  @UC-ANTIGRAVITY-6
  Scenario: Prepare without changing the project
    Given a new Antigravity conversation
    When the host requests a read-only launch
    Then the launch uses the Antigravity read-only controls

  @UC-ANTIGRAVITY-7
  Scenario: Follow the turn through a request for help
    Given a new Antigravity conversation
    When Antigravity reports activity, a request and the end of the turn
    Then the conversation works, needs me and finishes in order

  @UC-ANTIGRAVITY-8
  Scenario: Use a supported space setting and fall back on older versions
    Given Antigravity advertises accept-edits
    When a space requests accept-edits
    Then the requested mode is passed
    When an older copy advertises no modes
    And a space requests accept-edits
    Then the launch leaves the program default alone

  @UC-ANTIGRAVITY-9
  Scenario: Read the invocation rule for a manual skill
    Given a module offers a manual skill
    When the session notes list it
    Then I see the command and who may invoke it

  @UC-ANTIGRAVITY-8
  Scenario: Keep settings local to this session
    Given the session owns a workspace directory
    When I launch with session settings
    Then only the session directory and its settings are added

  @UC-ANTIGRAVITY-10
  Scenario: Choose another conversation and control context
    Given the introduction is open beside a build conversation
    When I inspect the conversation menu
    Then I can switch, start or disconnect and inspect the notes
    And I can compact while clearing requires confirmation

  @UC-ANTIGRAVITY-11
  Scenario: Connect an unplaced conversation
    Given a new conversation, not connected yet
    When I inspect the footer
    Then the footer offers copy-here

  @UC-ANTIGRAVITY-11
  Scenario: Recover after the project moves
    Given the session ended, its folder renamed
    When I inspect the footer
    Then the footer offers restart-moved and dismiss-moved and resume

  @UC-ANTIGRAVITY-12
  Scenario: Inspect a failed installation and retry
    Given nothing connected, the program missing
    When I inspect the footer
    Then the footer offers install-log and try-again
