import { describe, expect, it } from "vitest";

import { IPC_CHANNELS, IPC_EVENTS } from "./ipc.js";
import { isChannelAllowed, isRemoteEvent, READ_ONLY_CHANNELS, scopeForChannel } from "./ipc-scopes.js";

describe("ipc scopes", () => {
  it("limits conversation control to named operations, never administration", () => {
    for (const channel of ["sendMessage", "createSession", "stopRun", "forceStopRun", "resolveApproval", "listSessions"]) expect(isChannelAllowed(channel, ["control"])).toBe(true);
    expect(isChannelAllowed("forceStopRun", ["read"])).toBe(false);
    for (const channel of ["terminalStart", "updateSettings", "remotePair", "remoteRevoke", "writeFile", "deleteSession", "connectRelay", "analyticsStatus", "constructor"]) expect(isChannelAllowed(channel, ["control"])).toBe(false);
    // Tidying threads is reversible and allowed; deleting one is not.
    for (const channel of ["renameSession", "archiveSession", "restoreSession", "pinSession"]) {
      expect(isChannelAllowed(channel, ["control"])).toBe(true);
      expect(isChannelAllowed(channel, ["read"])).toBe(false);
    }
  });
  it("classifies every channel, so a new one cannot arrive unscoped", () => {
    for (const channel of Object.keys(IPC_CHANNELS)) {
      expect(["read", "write"]).toContain(scopeForChannel(channel));
    }
  });

  it("lets a reader have the whole of a message it can already see", () => {
    expect(scopeForChannel("messageText")).toBe("read");
    expect(isChannelAllowed("messageText", ["read"])).toBe(true);
  });

  it("defaults an unknown channel to write", () => {
    // A channel added tomorrow is a write until someone decides otherwise:
    // the failure has to be a viewer that cannot do something, never a viewer
    // that can do everything.
    expect(scopeForChannel("capsule:somethingNew")).toBe("write");
  });

  it("keeps share links and presence on the desktop, and lets a reader export what it reads", () => {
    for (const channel of ["revealDatabase", "retryStartup", "testNotification", "openNotificationSettings", "storageUse", "compactStorage", "createShareLink", "listShareLinks", "revokeShareLink", "threadPresence", "exportThreadMarkdown"]) {
      expect(scopeForChannel(channel)).toBe("write");
      expect(isChannelAllowed(channel, ["read", "control"])).toBe(false);
    }
    expect(isChannelAllowed("threadMarkdown", ["read"])).toBe(true);
  });

  it("keeps the machine out of a viewer's reach", () => {
    for (const channel of [
      "sendMessage",
      "relayStatus",
      "connectRelay",
      "disconnectRelay",
      "rememberRelay",
      "forgetRelay",
      "channelAvatar",
      "sharedChannelDetails",
      "updateSharedChannel",
      "manageSharedChannel",
      "channelReactions",
      "reactToChannelMessage",
      "listSharedChannels",
      "createSharedChannel",
      "channelMembership",
      "channelMembers",
      "inviteChannelMember",
      "removeChannelMember",
      "channelMessages",
      "postChannelMessage",
      "channelRouteStatus",
      "configureChannelRoute",
      "listSavedChannelRoutes",
      "removeChannelRoute",
      "runChannelHarness",
      "listChannelHarnessJobs",
      "shareChannelHarnessReply",
      "terminalStart",
      "terminalInput",
      "terminalAcknowledge",
      "terminalIdle",
      "clearBrowserData",
      "copyBrowserScreenshot",
      "captureBrowserElement",
      "emulateBrowserDevice",
      "listSimulators",
      "listSimulatorApps",
      "simulatorScreen",
      "simulatorAction",
      "readSimulatorSettings",
      "attachSimulator",
      "rewindSession",
      "updateFollowUps",
      "createBoardCard",
      "updateBoardCard",
      "setSessionTurnMode",
      "saveTextAttachment",
      "saveImageAttachment",
      "registerBrowserView",
      "setBrowserControl",
      "controlBackgroundBrowser",
      "inspectBackgroundBrowser",
      "setHarnessConfig",
      "verifyRun",
      "cancelVerification",
      "writeFile",
      "pickDirectory",
      "spawnHarness",
      "gitSubmitPullRequestReview",
      "writeGitText",
      "cancelGitText",
      "gitMergePullRequestStack",
      "gitPullRequestAction",
      "cancelClone",
      "gitRebasePullRequestStack",
      "updateSettings",
      "deleteProject",
      "resolveApproval",
      "openInApp",
      "addOpenInApp",
      "revealInFolder",
      "getDictationStatus",
      "startDictation",
      "finishDictation",
      "cancelDictation",
      "openDictationSettings",
      "flushStorage",
    ]) {
      expect(Object.keys(IPC_CHANNELS)).toContain(channel);
      expect(scopeForChannel(channel)).toBe("write");
      expect(isChannelAllowed(channel, ["read"])).toBe(false);
    }
  });

  it("lets a viewer read a conversation", () => {
    for (const channel of [
      "listSessions",
      "readSharedBrowser",
      "listMessagePage",
      "gitDiff",
      "getPullRequest",
      "getCommitDiff",
      "listRunEvents",
      "providerUsage",
    ]) {
      expect(isChannelAllowed(channel, ["read"])).toBe(true);
    }
  });

  it("gives a write scope the read channels too", () => {
    expect(isChannelAllowed("listSessions", ["write"])).toBe(true);
  });

  it("names only channels that exist", () => {
    for (const channel of READ_ONLY_CHANNELS) {
      expect(Object.keys(IPC_CHANNELS)).toContain(channel);
    }
  });
});

describe("remote events", () => {
  it("keeps shell output on this machine", () => {
    expect(isRemoteEvent(IPC_EVENTS.terminalData)).toBe(false);
    expect(isRemoteEvent(IPC_EVENTS.terminalExit)).toBe(false);
    expect(isRemoteEvent(IPC_EVENTS.dictation)).toBe(false);
  });

  it("forwards conversation state", () => {
    for (const event of [IPC_EVENTS.state, IPC_EVENTS.run, IPC_EVENTS.message, IPC_EVENTS.approval]) {
      expect(isRemoteEvent(event)).toBe(true);
    }
  });
});

describe("settings-file channels", () => {
  it("lets a viewer read settings and their problems, but never change a file or a folder's trust", () => {
    for (const channel of ["configGetEffective", "configGetDiagnostics"]) expect(isChannelAllowed(channel, ["read"])).toBe(true);
    for (const channel of ["configSetValue", "configOpenFile", "configTrust", "configReload", "configEditPermissionRule", "appRestart"]) {
      expect(scopeForChannel(channel)).toBe("write");
      expect(isChannelAllowed(channel, ["read"])).toBe(false);
      expect(isChannelAllowed(channel, ["control"])).toBe(false);
    }
  });
});

describe("command channels", () => {
  it("lets a viewer list commands but keeps expanding one, which may run shell, to the desktop", () => {
    expect(isChannelAllowed("commandsList", ["read"])).toBe(true);
    expect(scopeForChannel("commandsExpand")).toBe("write");
    expect(isChannelAllowed("commandsExpand", ["read"])).toBe(false);
    expect(isChannelAllowed("commandsExpand", ["control"])).toBe(false);
  });
});

describe("theme and keybinding channels", () => {
  it("keeps importing a theme, choosing a backdrop image and editing keybindings.json on the desktop", () => {
    for (const channel of ["themesImport", "keybindingsSet", "backdropChooseImage"]) {
      expect(scopeForChannel(channel)).toBe("write");
      expect(isChannelAllowed(channel, ["read"])).toBe(false);
      expect(isChannelAllowed(channel, ["control"])).toBe(false);
    }
  });
});

describe("MCP and profile channels", () => {
  it("keeps testing a server, which runs its command, switching one, and writing a profile on the desktop", () => {
    for (const channel of ["mcpTest", "mcpSetEnabled", "mcpAdd", "mcpRemove", "profilesCreate"]) {
      expect(scopeForChannel(channel)).toBe("write");
      expect(isChannelAllowed(channel, ["read"])).toBe(false);
      expect(isChannelAllowed(channel, ["control"])).toBe(false);
    }
  });
});

describe("status line and automation channels", () => {
  it("keeps running a status line command, and running or pausing an automation, on the desktop", () => {
    for (const channel of ["statusLineRun", "automationsRunNow", "automationsSetEnabled", "automationsDismissMissed", "automationsCreate", "automationsUpdate", "automationsRemove"]) {
      expect(scopeForChannel(channel)).toBe("write");
      expect(isChannelAllowed(channel, ["read"])).toBe(false);
      expect(isChannelAllowed(channel, ["control"])).toBe(false);
    }
  });
});

describe("plugin channels", () => {
  it("keeps inspecting, installing, configuring and removing plugins on the desktop", () => {
    for (const channel of ["pluginsInspect", "pluginsInstall", "pluginsDiscard", "pluginsSetEnabled", "pluginsConfigure", "pluginsUninstall"]) {
      expect(scopeForChannel(channel)).toBe("write");
      expect(isChannelAllowed(channel, ["read"])).toBe(false);
      expect(isChannelAllowed(channel, ["control"])).toBe(false);
    }
  });
});

describe("follow-up channels", () => {
  it("lets a viewer read the queue and conversation control change it, but not a read-only device", () => {
    expect(isChannelAllowed("getFollowUps", ["read"])).toBe(true);
    expect(isChannelAllowed("updateFollowUps", ["read"])).toBe(false);
    expect(isChannelAllowed("updateFollowUps", ["control"])).toBe(true);
  });
});

describe("board channels", () => {
  it("keeps making, linking, starting and finishing cards away from any paired device that is not trusted to write", () => {
    for (const channel of ["createBoardCard", "updateBoardCard"]) {
      expect(isChannelAllowed(channel, ["read"])).toBe(false);
      expect(isChannelAllowed(channel, ["control"])).toBe(false);
      expect(isChannelAllowed(channel, ["write"])).toBe(true);
    }
  });
});

describe("plan mode channel", () => {
  it("lets conversation control switch Plan and Act, but not a read-only device", () => {
    expect(isChannelAllowed("setSessionTurnMode", ["read"])).toBe(false);
    expect(isChannelAllowed("setSessionTurnMode", ["control"])).toBe(true);
  });
});

describe("what conversation control adds", () => {
  it("lets a trusted device settle, choose a model, steer, commit and push, and a read-only one none of them", () => {
    for (const channel of ["triageSession", "discoverHarness", "setSessionModel", "steerHarness", "gitCommit", "gitPush"]) {
      expect(isChannelAllowed(channel, ["read"]), channel).toBe(false);
      expect(isChannelAllowed(channel, ["control"]), channel).toBe(true);
    }
  });
  it("keeps discarding, pulling, branches, pull requests and other agent settings on the computer", () => {
    for (const channel of ["gitDiscard", "gitPull", "gitStage", "gitApplyHunk", "gitCreateBranch", "gitOperation", "gitCreatePullRequest", "gitMergePullRequest",
      "setHarnessOption", "setHarnessConfig", "spawnHarness", "deleteSession", "updateSettings"]) {
      expect(Object.keys(IPC_CHANNELS), channel).toContain(channel);
      expect(isChannelAllowed(channel, ["control"]), channel).toBe(false);
    }
  });
});
