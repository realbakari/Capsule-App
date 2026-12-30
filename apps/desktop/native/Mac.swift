import AppIntents
import AppKit

/*
 * What macOS offers only to native code: the Services menu, and the actions in
 * Shortcuts, Spotlight and Siri. Electron loads this file as an add-on, and
 * every request goes to `main/mac-requests.ts`, which checks it and does the work.
 */

private struct Reply: Decodable {
  struct Project: Decodable { let id: String; let name: String }
  var error: String?
  var projects: [Project]?
  var said: String?
  var titles: [String]?
}

@available(macOS 13.0, *)
private struct Refusal: Error, CustomLocalizedStringResourceConvertible {
  let message: String
  var localizedStringResource: LocalizedStringResource { "\(message)" }
}

/// Requests go to JavaScript from any thread, as JSON. Those that want an answer get it by number.
private final class Bridge: NSObject, @unchecked Sendable {
  static let shared = Bridge()
  private let lock = NSLock()
  private var waiting: [Int: CheckedContinuation<Reply, Never>] = [:]
  private var last = 0
  var toJavaScript: napi_threadsafe_function?

  func send(_ request: [String: Any]) {
    guard let toJavaScript, let data = try? JSONSerialization.data(withJSONObject: request) else { return }
    napi_call_threadsafe_function(toJavaScript, strdup(String(decoding: data, as: UTF8.self)), 1)
  }

  @available(macOS 13.0, *)
  func ask(_ request: [String: Any]) async throws -> Reply {
    let reply = await withCheckedContinuation { continuation in
      let id = lock.withLock { last += 1; waiting[last] = continuation; return last }
      send(request.merging(["id": id]) { $1 })
    }
    if let error = reply.error { throw Refusal(message: error) }
    return reply
  }

  func answer(_ id: Int, _ json: String) {
    let continuation = lock.withLock { waiting.removeValue(forKey: id) }
    continuation?.resume(returning: (try? JSONDecoder().decode(Reply.self, from: Data(json.utf8))) ?? Reply(error: "Capsule could not answer."))
  }

  /// Named in Info.plist as the message of the "Send to Capsule" service.
  @objc func sendToCapsule(_ pasteboard: NSPasteboard, userData: String, error: AutoreleasingUnsafeMutablePointer<NSString>) {
    let files = pasteboard.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL] ?? []
    send(["kind": "send", "files": files.map(\.path), "text": files.isEmpty ? pasteboard.string(forType: .string) ?? "" : ""])
  }
}

@available(macOS 13.0, *)
struct ProjectEntity: AppEntity {
  static let typeDisplayRepresentation: TypeDisplayRepresentation = "Project"
  static let defaultQuery = ProjectQuery()
  let id: String
  let name: String
  var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)", image: .init(systemName: "folder")) }
}

@available(macOS 13.0, *)
struct ProjectQuery: EntityStringQuery {
  func suggestedEntities() async throws -> [ProjectEntity] {
    try await Bridge.shared.ask(["kind": "projects"]).projects?.map { ProjectEntity(id: $0.id, name: $0.name) } ?? []
  }
  func entities(for identifiers: [String]) async throws -> [ProjectEntity] {
    try await suggestedEntities().filter { identifiers.contains($0.id) }
  }
  func entities(matching string: String) async throws -> [ProjectEntity] {
    try await suggestedEntities().filter { $0.name.localizedCaseInsensitiveContains(string) }
  }
}

@available(macOS 13.0, *)
struct StartTask: AppIntent {
  static let title: LocalizedStringResource = "Start a Task"
  static let description = IntentDescription("Hands a task to the project’s agent in a new conversation, with your usual permissions.")
  static var parameterSummary: some ParameterSummary { Summary("Start \(\.$task) in \(\.$project)") }

  @Parameter(title: "Task", inputOptions: .init(multiline: true), requestValueDialog: "What should the agent do?")
  var task: String
  @Parameter(title: "Project", requestValueDialog: "Which project?")
  var project: ProjectEntity

  func perform() async throws -> some IntentResult & ProvidesDialog {
    let reply = try await Bridge.shared.ask(["kind": "start", "projectId": project.id, "text": task])
    return .result(dialog: "\(reply.said ?? "Started.")")
  }
}

@available(macOS 13.0, *)
struct WhatNeedsMe: AppIntent {
  static let title: LocalizedStringResource = "What’s Waiting on Me"
  static let description = IntentDescription("Says which conversations wait for your answer or stopped with a problem.")

  func perform() async throws -> some IntentResult & ReturnsValue<[String]> & ProvidesDialog {
    let reply = try await Bridge.shared.ask(["kind": "waiting"])
    return .result(value: reply.titles ?? [], dialog: "\(reply.said ?? "Nothing needs you.")")
  }
}

@available(macOS 13.0, *)
struct CapsuleShortcuts: AppShortcutsProvider {
  static var appShortcuts: [AppShortcut] {
    AppShortcut(intent: StartTask(), phrases: ["Start a task in \(.applicationName)", "Start a \(.applicationName) task in \(\.$project)"],
                shortTitle: "Start a Task", systemImageName: "square.and.pencil")
    AppShortcut(intent: WhatNeedsMe(), phrases: ["What’s waiting on me in \(.applicationName)", "What needs me in \(.applicationName)"],
                shortTitle: "What’s Waiting on Me", systemImageName: "tray")
  }
}

/// Node-API's NAPI_AUTO_LENGTH: the text ends at its zero byte.
private let autoLength = -1

private func arguments(_ env: napi_env?, _ info: napi_callback_info?, _ count: Int) -> [napi_value?] {
  var count = count
  var values = [napi_value?](repeating: nil, count: count)
  napi_get_cb_info(env, info, &count, &values, nil, nil)
  return values
}

/// start(handler): everything macOS asks for from now on goes to the handler, as JSON.
private func start(_ env: napi_env?, _ info: napi_callback_info?) -> napi_value? {
  var name: napi_value?
  napi_create_string_utf8(env, "capsule-mac", autoLength, &name)
  napi_create_threadsafe_function(env, arguments(env, info, 1)[0], nil, name, 0, 1, nil, nil, nil, { env, handler, _, data in
    guard let text = data?.assumingMemoryBound(to: CChar.self) else { return }
    defer { free(text) }
    guard let env, let handler else { return }
    var receiver: napi_value?, json: napi_value?
    napi_get_undefined(env, &receiver)
    napi_create_string_utf8(env, text, autoLength, &json)
    napi_call_function(env, receiver, handler, 1, &json, nil)
  }, &Bridge.shared.toJavaScript)
  // Waiting for a request must not keep Capsule from quitting.
  napi_unref_threadsafe_function(env, Bridge.shared.toJavaScript)
  NSApp.servicesProvider = Bridge.shared
  return nil
}

/// answer(id, json)
private func answer(_ env: napi_env?, _ info: napi_callback_info?) -> napi_value? {
  let given = arguments(env, info, 2)
  var id: Int32 = 0, length = 0
  napi_get_value_int32(env, given[0], &id)
  napi_get_value_string_utf8(env, given[1], nil, 0, &length)
  var json = [CChar](repeating: 0, count: length + 1)
  napi_get_value_string_utf8(env, given[1], &json, json.count, &length)
  Bridge.shared.answer(Int(id), String(cString: json))
  return nil
}

/// projectsChanged(): Siri learns the names it can be told.
private func projectsChanged(_ env: napi_env?, _ info: napi_callback_info?) -> napi_value? {
  if #available(macOS 13.0, *) { CapsuleShortcuts.updateAppShortcutParameters() }
  return nil
}

@_cdecl("napi_register_module_v1")
public func register(_ env: napi_env?, _ exports: napi_value?) -> napi_value? {
  for (name, function) in [("start", start), ("answer", answer), ("projectsChanged", projectsChanged)] as [(String, napi_callback)] {
    var value: napi_value?
    napi_create_function(env, name, autoLength, function, nil, &value)
    napi_set_named_property(env, exports, name, value)
  }
  return exports
}
