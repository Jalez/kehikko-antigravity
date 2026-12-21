@UC-ANTIGRAVITY-3
@world:security
Feature: Only the person's own Kehikot is answered
  Kehikot starts the module with a launch key, and the module answers a program's call only when it carries it.
  The doors the module writes for a conversation carry the key, in a file only the person can read.

  Scenario: The module answers a program only with Kehikot's launch key
    Given Kehikot started the module with a launch key
    When a program on this computer asks the module for its tools without the key
    Then it is refused for want of the key: "did not carry its launch key"
    When it asks again with the key
    Then the module’s tools are listed

  Scenario: A conversation's doors carry the launch key, in a file only the person can read
    Given Kehikot started the module with a launch key
    When the module writes the doors Kehikot hands a conversation
    Then every door carries the launch key
    And only the person can read the file they are written in
